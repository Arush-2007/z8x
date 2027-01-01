import { aStep, choose, expectText, openPage, openPanel, save } from "./panels";
import { expect, test } from "./setup";

const request = (settings = {}) =>
  aStep("ask", "http-request", {
    method: "GET",
    url: "https://example.com",
    ...settings,
  });

test("a hint shows for the mouse and the keyboard, and lies over no setting", async ({
  signedIn,
}) => {
  const page = await signedIn("hint-box");
  await openPage(page, { steps: [request()] });
  const panel = await openPanel(page, "HTTP_REQUEST_1");
  const hint = page.locator('[data-slot="help-box"]');
  await expect(hint).toBeHidden();
  await expect(panel.getByText(/^Type a fixed URL/)).toHaveClass("sr-only");
  await expect(
    panel.getByRole("button", { name: "About Endpoint URL" }),
  ).toHaveCount(0);

  const method = panel.getByRole("combobox", { name: "Method" });
  await method.hover();
  await expect(hint).toHaveText("The HTTP method to use for this request");
  const [box, frame] = await Promise.all([
    hint.boundingBox(),
    panel.boundingBox(),
  ]);
  expect((box?.x ?? 0) + (box?.width ?? 0)).toBeLessThan(frame?.x ?? 0);
  await panel.getByRole("button", { name: "Save" }).hover();
  await expect(hint).toBeHidden();

  await method.focus();
  await page.keyboard.press("Tab");
  const url = panel.getByLabel("Endpoint URL");
  await expect(url).toBeFocused();
  await expect(hint).toHaveText(/^Type a fixed URL/);
  await expect(url).toHaveAccessibleDescription(/^Type a fixed URL/);
  // It does not stand in the way of a person who types.
  await page.keyboard.type("/");
  await expect(hint).toBeHidden();

  // A narrow window has no room beside the panel, and still shows it only here.
  await page.setViewportSize({ width: 390, height: 844 });
  await expect(panel.getByText(/^Type a fixed URL/)).toHaveClass("sr-only");
  await method.hover();
  await expect(hint).toHaveText("The HTTP method to use for this request");
  await expect(hint).toBeInViewport({ ratio: 1 });
});

test("an option is explained while the person looks at it", async ({
  signedIn,
}) => {
  const page = await signedIn("hint-option");
  await openPage(page, { steps: [aStep("write", "ai")] });
  await page.route("**/api/connections*", (route) =>
    route.fulfill({
      json: {
        login: {
          app: "ai",
          name: "AI",
          icon: "sparkles",
          description: "",
          kind: "key",
          isAvailable: true,
          browser: null,
          ways: [],
          scopeNames: {},
          hasOwnName: false,
        },
        saved: [
          {
            id: "key",
            name: "My key",
            accountName: "My key",
            scopes: [],
            isRefused: false,
          },
        ],
      },
    }),
  );
  const panel = await openPanel(page, "AI_1");
  await panel.getByRole("combobox", { name: "Model" }).click();
  const option = page.getByRole("option", { name: "Better writing" });
  await option.hover();
  const hint = page.locator('[data-slot="help-box"]');
  const about = (await option.getAttribute("data-help")) ?? "";
  expect(about).not.toBe("");
  await expect(hint).toHaveText(about);
  await page.keyboard.press("Escape");
  await expect(hint.getByText(about)).toBeHidden();
});

test("the help of a value fits the chosen comparison", async ({ signedIn }) => {
  const page = await signedIn("hint-value");
  await openPage(page, {
    steps: [
      aStep("if", "condition", {
        value: "a",
        operator: "equals",
        compareTo: "0",
      }),
    ],
  });
  const panel = await openPanel(page, "CONDITION_1");
  const value = panel.getByLabel("Value", { exact: true });
  const hint = page.locator('[data-slot="help-box"]');
  await value.hover();
  await expect(hint).toHaveCount(0);
  await choose(panel, "Operator", "Greater than");
  await value.hover();
  await expect(hint).toHaveText(
    "Both sides must be numbers, or the answer is no.",
  );
  await choose(panel, "Operator", "Before (date)");
  await value.hover();
  await expect(hint).toHaveText(/^Write a date as 2027-01-31/);
  await expect(value).toHaveAccessibleDescription(/^Write a date as/);
});

test("Save opens Options when something is wrong there", async ({
  signedIn,
}) => {
  const page = await signedIn("wrong-option");
  const wrong = "A header has a name that cannot be sent";
  await openPage(page, { steps: [request({ headers: { a: "b" } })] });
  await page.route(
    "**/api/settings-check",
    (route) =>
      route.fulfill({
        json: { problems: [{ setting: "headers", message: wrong }] },
      }),
    { times: 1 },
  );
  const panel = await openPanel(page, "HTTP_REQUEST_1");
  const side = panel.getByRole("dialog", { name: "Options" });
  await expect(side).toBeHidden();
  await panel.getByRole("button", { name: "Save" }).click();
  await expect(side.getByText(wrong)).toBeVisible();
  await side.getByLabel("Headers: value 1").fill("c");
  await expect(side.getByText(wrong)).toBeHidden();
  await save(panel);
});

test.describe("on a phone", () => {
  test.use({
    viewport: { width: 390, height: 844 },
    isMobile: true,
    hasTouch: true,
  });
  test("on a phone every card takes the whole width, and a tap shows a hint", async ({
    signedIn,
  }) => {
    const page = await signedIn("phone-panel");
    await openPage(page, {
      steps: [aStep("hook", "webhook-trigger"), request()],
    });
    const panel = await openPanel(page, "HTTP_REQUEST_1");
    // No help text stands in the panel. A finger cannot stay over a setting, so
    // there is a button to tap.
    const hint = page.locator('[data-slot="help-box"]');
    for (const text of await panel.locator("p[id$=-help]").all()) {
      await expect(text).toHaveClass("sr-only");
    }
    await expect(hint).toBeHidden();
    const about = panel.getByRole("button", { name: "About Endpoint URL" });
    await about.tap();
    await expect(hint).toHaveText(/^Type a fixed URL/);
    await expect(hint).toBeInViewport({ ratio: 1 });
    await about.tap();
    await expect(hint).toBeHidden();
    await about.tap();
    await expect(hint).toBeVisible();
    await panel.getByRole("heading", { name: "HTTP Request" }).last().tap();
    await expect(hint).toBeHidden();
    const fits = () =>
      page.evaluate(
        "document.documentElement.scrollWidth <= window.innerWidth",
      );
    expect(await fits()).toBe(true);

    const url = panel.getByRole("textbox", { name: "Endpoint URL" });
    await url.fill("https://example.com/");
    for (const [opener, name] of [
      ["Options", "Options"],
      ["Select field", "Select field"],
    ] as const) {
      const button = panel.getByRole("button", { name: opener, exact: true });
      await button.first().click();
      const side = panel.getByRole("dialog", { name });
      await expect(side).toBeVisible();
      const width = (await side.boundingBox())?.width ?? 0;
      expect(width).toBeGreaterThan(360);
      expect(await fits()).toBe(true);
      await page.keyboard.press("Escape");
      await expect(side).toBeHidden();
      await expect(panel).toBeVisible();
      await expect(button.first()).toBeFocused();
    }
    await expectText(url, "https://example.com/");
  });
});

test("a step is filled in and saved with the keyboard alone", async ({
  signedIn,
}) => {
  const page = await signedIn("keys-only");
  await openPage(page, {
    steps: [
      { ...aStep("hook", "webhook-trigger"), name: "Hook" },
      aStep("text", "format-text", { text: "", change: "none" }),
    ],
  });
  await page.getByRole("button", { name: "Open FORMAT_TEXT_1" }).focus();
  await page.keyboard.press("Enter");
  const panel = page.getByRole("dialog", { name: "FORMAT_TEXT_1" });
  const text = panel.getByLabel("Text", { exact: true });
  await text.focus();
  await page.keyboard.type("Dear @<hook.bo");
  await page.keyboard.press("Enter");
  await expectText(text, "Dear @<Hook.body>@");
  await page.keyboard.press("Tab");
  await page.keyboard.press("Enter");
  const picker = page.getByRole("dialog", { name: "Select field" });
  await expect(picker.getByLabel("Search fields")).toBeFocused();
  // One step back, and then out, to where the person was.
  await page.keyboard.press("Enter");
  await page.keyboard.press("Escape");
  await expect(picker.getByText("Previous steps")).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(picker).toBeHidden();
  await expect(
    panel.getByRole("button", { name: "Select field" }),
  ).toBeFocused();
  await panel.getByRole("button", { name: "Save", exact: true }).focus();
  await page.keyboard.press("Enter");
  await expect(panel).toBeHidden();
});

test("letters that are put together are written once, beside a chip", async ({
  signedIn,
}) => {
  const page = await signedIn("hindi");
  await openPage(page, {
    steps: [
      { ...aStep("hook", "webhook-trigger"), name: "Hook" },
      aStep("text", "format-text", { text: "@<hook.body>@", change: "none" }),
    ],
  });
  const panel = await openPanel(page, "FORMAT_TEXT_1");
  const text = panel.getByLabel("Text", { exact: true });
  await text.focus();
  await text.press("End");
  const keyboard = await page.context().newCDPSession(page);
  for (const soFar of ["न", "नम", "नमस्"]) {
    await keyboard.send("Input.imeSetComposition", {
      text: soFar,
      selectionStart: soFar.length,
      selectionEnd: soFar.length,
    });
  }
  await keyboard.send("Input.insertText", { text: "नमस्ते" });
  await expectText(text, "@<Hook.body>@नमस्ते");
  await text.press("Backspace");
  await text.press("Control+z");
  await expectText(text, "@<Hook.body>@नमस्ते");
  await text.press("Home");
  await text.pressSequentially("1 ");
  await expectText(text, "1 @<Hook.body>@नमस्ते");
  await save(panel);
});
