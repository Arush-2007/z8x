import type { Page } from "@playwright/test";
import type { JsonObject } from "@z8x/core/contracts";
import {
  addPublished,
  addRun,
  aStep,
  expectText,
  openPage,
  openPanel,
  pickerOf,
  save,
  savedStep,
} from "./panels";
import { address } from "./settings";
import { expect, test } from "./setup";

test("the picker shows what the latest runs gave, and writes it", async ({
  signedIn,
  database,
}) => {
  const page = await signedIn("kiran");
  const steps = [
    aStep("form", "google-form"),
    aStep("ask", "http-request", { method: "GET", url: "https://a.example" }),
    aStep("large", "code", { code: "return 1;" }),
    aStep("if", "condition"),
  ];
  const workflow = await addPublished(database, "kiran", steps.slice(0, 3));
  await addRun(
    database,
    workflow,
    "form",
    [
      {
        responses: {
          Name: "Asha",
          "Phone no.": "98200",
          "A < B": "yes",
          "Bill\nno.": "7",
          Comment: `Please ${"call me ".repeat(12)}tomorrow`,
        },
      },
    ],
    { large: { kind: "file", key: "runs/1/large.json", count: 1 } },
  );
  const reads: string[] = [];
  page.on("request", (request) => {
    if (request.url().includes("/samples?")) reads.push(request.url());
  });
  await openPage(page, { ...workflow, steps });
  expect(reads).toEqual([]);

  const panel = await openPanel(page, "CONDITION_1");
  const picker = pickerOf(page);
  const field = panel.getByLabel("Field", { exact: true });
  await panel.getByRole("button", { name: "Select field" }).first().click();
  await expect(
    picker.getByRole("button", { name: /GOOGLE_FORM_1/ }),
  ).toBeVisible();
  // All steps are asked for together.
  expect(new URL(reads[0] ?? "").searchParams.getAll("step")).toEqual([
    "form",
    "ask",
    "large",
  ]);

  // It stands beside the panel, and does not cover it.
  const [side, dialog] = [
    await picker.boundingBox(),
    await panel.boundingBox(),
  ];
  expect(side?.x).toBeGreaterThan((dialog?.x ?? 0) + (dialog?.width ?? 0));

  // The keys belong to the picker after `@<`. The person never leaves the field.
  await field.pressSequentially("Call @<");
  await field.press("ArrowDown");
  await field.press("Enter");
  await expect(
    picker.getByText("Run the workflow once to see all fields."),
  ).toBeVisible();
  await field.press("Escape");
  await expect(
    picker.getByRole("button", { name: /GOOGLE_FORM_1/ }),
  ).toBeVisible();

  await field.pressSequentially("google_form_1.resp");
  await expect(picker.getByText("Asha", { exact: true })).toBeVisible();
  const blocked = picker.getByRole("button", { name: /^A < B/ });
  await expect(blocked).toBeDisabled();
  await expect(blocked).toHaveAccessibleName(
    /A name with < or > cannot be used\.$/,
  );
  await field.pressSequentially("onses.ph");
  await expect(picker.getByText("98200", { exact: true })).toBeVisible();
  await field.press("Enter");
  await expectText(field, "Call @<GOOGLE_FORM_1.responses.Phone no.>@");
  await expect(field).toBeFocused();

  // With the mouse, into another field.
  const value = panel.getByLabel("Value", { exact: true });
  await panel.getByRole("button", { name: "Select field" }).last().click();
  await expect(picker).toHaveCount(1);
  // Reading a long example picks nothing, and the picker stays.
  await picker.getByRole("button", { name: /GOOGLE_FORM_1/ }).click();
  await picker
    .getByRole("button", { name: "Show full example", exact: true })
    .last()
    .click();
  const popup = page.getByRole("dialog", { name: "Example" });
  await expect(popup.getByText(/^Please call .* tomorrow$/)).toBeVisible();
  await popup.getByRole("button", { name: "Close" }).first().click();
  await expect(popup).toHaveCount(0);
  await expectText(value, "");
  await picker
    .getByRole("button", { name: "Back to the list of nodes" })
    .click();
  await picker.getByRole("button", { name: /CODE_1/ }).click();
  await expect(
    picker.getByText("The last output is too large to show here."),
  ).toBeVisible();
  await picker.getByRole("button", { name: /^Result/ }).click();
  await expectText(value, "@<CODE_1.result>@");
  // An input cannot hold the line break of this question, so it shows a sign.
  await value.pressSequentially(" @<google_form_1.responses.bill");
  await value.press("Enter");
  await value.pressSequentially("!");
  await expectText(value, /Bill↵no\.>@!$/);

  await save(panel);
  // The ids are saved, so a new name of a step changes nothing.
  expect((await savedStep(page, "if")).settings).toMatchObject({
    value: "Call @<form.responses.Phone no.>@",
    compareTo: "@<large.result>@ @<form.responses.Bill\nno.>@!",
  });
});

test("a formula and code get the values they use by a short name", async ({
  signedIn,
}) => {
  const page = await signedIn("nila");
  await openPage(page, {
    steps: [
      aStep("hook", "webhook-trigger"),
      aStep("sum", "calculator"),
      aStep("code", "code"),
    ],
  });
  let panel = await openPanel(page, "CALCULATOR_1");
  const picker = pickerOf(page);
  const pickBody = async () => {
    await picker.getByRole("button", { name: /WEBHOOK_TRIGGER_1/ }).click();
    await picker.getByRole("button", { name: /^Request body/ }).click();
  };
  const formula = panel.getByRole("textbox", { name: "Expression" });
  const insert = panel.getByRole("button", { name: /^Insert a field/ });
  await insert.click();
  await pickBody();
  await panel.getByRole("button", { name: "×" }).click();
  await panel.getByRole("button", { name: "2", exact: true }).click();
  await panel.getByRole("button", { name: "+", exact: true }).click();
  await insert.click();
  await pickBody();
  // The person goes on typing where the name was written.
  await expect(picker).toHaveCount(0);
  await expect(formula).toBeFocused();
  // The same field twice is one value.
  await expect(formula).toHaveValue("body * 2 + body");
  const values = panel.getByRole("group", { name: "Values" });
  await expectText(
    values.getByLabel("Value of body"),
    "@<WEBHOOK_TRIGGER_1.body>@",
  );

  const name = values.getByLabel("Name of body");
  await name.fill("2nd");
  await expect(values.getByText(/^Use letters/)).toBeVisible();
  await name.fill("price");
  await name.press("Enter");
  await expect(formula).toHaveValue("price * 2 + price");
  await save(panel);
  expect((await savedStep(page, "sum")).settings).toEqual({
    formula: "price * 2 + price",
    values: { price: "@<hook.body>@" },
  });

  // Without its value the formula cannot be calculated, and the panel says so.
  await openPanel(page, "CALCULATOR_1");
  await values.getByRole("button", { name: "Remove price" }).click();
  await expect(values).toBeHidden();
  await panel.getByRole("button", { name: "Save" }).click();
  await expect(panel.getByText(/price/).last()).toBeVisible();
  await expect(panel).toBeVisible();
  await formula.fill("1 + 1");
  await save(panel);

  panel = await openPanel(page, "CODE_1");
  const code = panel.getByRole("textbox", { name: "Code" });
  await code.fill("return ");
  await panel.getByRole("button", { name: /^Insert a field/ }).click();
  await pickBody();
  await expect(code).toHaveValue("return input.body");
  await save(panel);
  expect((await savedStep(page, "code")).settings).toEqual({
    code: "return input.body",
    values: { body: "@<hook.body>@" },
  });
});

test("the title renames the step", async ({ signedIn }) => {
  const page = await signedIn("priya");
  const steps = [
    aStep("one", "format-text", { text: "a", change: "none" }),
    { ...aStep("two", "manual-trigger"), name: "START" },
  ];
  await openPage(page, { steps });
  const panel = await openPanel(page, "FORMAT_TEXT_1");
  const dialog = page.getByRole("dialog", { name: "Rename step" });
  const rename = async (name: string) => {
    if (!(await dialog.isVisible())) {
      await panel.getByRole("button", { name: "Rename step" }).click();
    }
    await page.getByLabel("Step name", { exact: true }).fill(name);
    await page.getByLabel("Step name", { exact: true }).press("Enter");
  };
  await rename("नाम");
  await expect(
    dialog.getByText(
      "A name can have the letters A to Z, digits and _. Other letters cannot be used.",
    ),
  ).toBeVisible();
  await rename("START");
  await expect(
    dialog.getByText("You can't name two nodes the same"),
  ).toBeVisible();
  // Escape ends only the renaming.
  await page.getByLabel("Step name", { exact: true }).press("Escape");
  await expect(
    panel.getByRole("button", { name: "Rename step" }),
  ).toBeFocused();
  await expect(
    panel.getByText("FORMAT_TEXT_1", { exact: true }).last(),
  ).toBeVisible();

  await rename("Welcome text");
  const renamed = page.getByRole("dialog", { name: "Welcome_text" });
  await save(renamed);
  expect((await savedStep(page, "one")).name).toBe("Welcome_text");
});

test("closing asks before it throws changes away", async ({ signedIn }) => {
  const page = await signedIn("tara");
  await openPage(page, {
    steps: [aStep("one", "format-text", { text: "a", change: "upper" })],
  });
  const panel = await openPanel(page, "FORMAT_TEXT_1");
  const close = panel.getByRole("button", { name: "Close", exact: true });
  await close.click();
  await expect(panel).toBeHidden();

  await openPanel(page, "FORMAT_TEXT_1");
  await panel.getByLabel("Text", { exact: true }).fill("b");
  await close.click();
  const question = page.getByRole("alertdialog");
  await question.getByRole("button", { name: "Keep editing" }).click();
  await expectText(panel.getByLabel("Text", { exact: true }), "b");
  await close.click();
  await question.getByRole("button", { name: "Close without saving" }).click();
  await expect(panel).toBeHidden();
  expect((await savedStep(page, "one")).settings).toMatchObject({ text: "a" });
});

test("what is wrong pops up at its field, and the panel stays open", async ({
  signedIn,
}) => {
  const page = await signedIn("uma");
  await openPage(page, {
    steps: [
      aStep("ask", "http-request"),
      aStep("if", "condition", {
        value: "@<gone.body>@",
        operator: "equals",
        compareTo: "1",
      }),
    ],
    problems: [
      {
        stepId: "if",
        setting: "value",
        kind: "reference",
        message: "The step it reads from is gone",
      },
    ],
  });
  // Found by the editor, so it is there from the beginning.
  let panel = await openPanel(page, "CONDITION_1");
  const field = panel.getByLabel("Field", { exact: true });
  await expect(field).toHaveAccessibleDescription(/reads from is gone/);
  await field.fill("1");
  await expect(panel.getByText("reads from is gone")).toBeHidden();
  await save(panel);

  panel = await openPanel(page, "HTTP_REQUEST_1");
  const url = panel.getByLabel("Endpoint URL");
  await url.fill("example.com");
  await panel.getByRole("button", { name: "Save" }).click();
  await expect(url).toHaveAccessibleDescription(/must start with https:/);
  await expect(url).toHaveAttribute("aria-invalid", "true");
  await url.fill("https://example.com");

  // Nothing that was typed is lost when the session has ended.
  await page.context().clearCookies();
  await panel.getByRole("button", { name: "Save" }).click();
  await expect(page.getByRole("alert")).toContainText("You are signed out.");
  await expectText(url, "https://example.com");
});

test("nothing changes while the panel saves, and closing stops it", async ({
  signedIn,
}) => {
  const page = await signedIn("meera");
  await openPage(page, {
    steps: [
      aStep("one", "format-text", { text: "old", change: "none" }),
      aStep("two", "condition"),
    ],
  });
  const answers: (() => void)[] = [];
  await page.route("**/api/settings-check", async (route) => {
    await new Promise<void>((answer) => answers.push(answer));
    await route.continue();
  });
  const panel = await openPanel(page, "FORMAT_TEXT_1");
  const text = panel.getByLabel("Text", { exact: true });
  await text.fill("new");
  await panel.getByRole("button", { name: "Save" }).click();
  await expect.poll(() => answers.length).toBe(1);
  await page.keyboard.type("lost?");
  await panel.getByRole("button", { name: "Close", exact: true }).click();
  await page
    .getByRole("alertdialog")
    .getByRole("button", { name: "Close without saving" })
    .click();
  await expect(panel).toBeHidden();

  // The answer comes when another panel is open.
  const other = await openPanel(page, "CONDITION_1");
  const field = other.getByLabel("Field", { exact: true });
  await field.fill("typed here");
  const answered = page.waitForResponse("**/api/settings-check");
  answers[0]?.();
  await answered;
  await expectText(field, "typed here");
  expect((await savedStep(page, "one")).settings).toMatchObject({
    text: "old",
  });
});

test("a refused name keeps the panel open", async ({ signedIn }) => {
  const page = await signedIn("neha");
  await openPage(page, {
    steps: [
      aStep("one", "format-text", { text: "a", change: "none" }),
      { ...aStep("two", "manual-trigger"), name: "TAKEN" },
    ],
  });
  const panel = await openPanel(page, "FORMAT_TEXT_1");
  await panel.getByRole("button", { name: "Rename step" }).click();
  const name = page.getByLabel("Step name", { exact: true });
  await name.fill("TAKEN");
  await page.getByRole("button", { name: "Done" }).click();
  await expect(name).toBeFocused();
  await expect(page.getByRole("alert")).toContainText("two nodes the same");
  await name.fill("FREE");
  await page.getByRole("button", { name: "Done" }).click();
  await page.getByRole("button", { name: "Save" }).click();
  await expect(page.getByRole("button", { name: "Open FREE" })).toBeVisible();
});

test("a body is not lost by looking at it in the other way", async ({
  signedIn,
}) => {
  const page = await signedIn("rohan");
  const request = (id: string, body: JsonObject) => ({
    ...aStep(id, "http-request", {
      method: "POST",
      url: "https://a.example",
      body,
    }),
    name: id,
  });
  await openPage(page, {
    steps: [request("FLAT", { amount: 5 }), request("DEEP", { a: { b: 1 } })],
  });
  let panel = await openPanel(page, "FLAT");
  await panel.getByRole("radio", { name: "Text", exact: true }).click();
  await expect(
    panel.getByRole("textbox", { name: "Request Body" }),
  ).toHaveValue('{\n  "amount": 5\n}');
  await save(panel);
  expect((await savedStep(page, "FLAT")).settings.body).toEqual({ amount: 5 });

  panel = await openPanel(page, "DEEP");
  await panel.getByRole("radio", { name: "Fields", exact: true }).click();
  await expect(panel.getByRole("alert")).toContainText("Fields can only show");
  await save(panel);
  expect((await savedStep(page, "DEEP")).settings.body).toEqual({
    a: { b: 1 },
  });
});

test("a schedule shows the time that it saves", async ({ signedIn }) => {
  const page = await signedIn("sana");
  await openPage(page, { steps: [aStep("s", "schedule-trigger")] });
  const panel = await openPanel(page, "SCHEDULE_TRIGGER_1");
  await panel.getByLabel("Hour", { exact: true }).fill("25");
  await expect(panel.getByLabel("Hour", { exact: true })).toHaveValue("23");
  await panel.getByLabel("Minute", { exact: true }).fill("75");
  await expect(panel.getByLabel("Minute", { exact: true })).toHaveValue("59");
  await save(panel);
  expect((await savedStep(page, "s")).settings).toMatchObject({
    cron: "59 23 * * *",
  });
});

const clipboard = (page: Page) =>
  page.evaluate<string>("navigator.clipboard.readText()");

test("a webhook shows its address, and can get a new one", async ({
  signedIn,
  database,
}) => {
  const page = await signedIn("vikram");
  await page.context().grantPermissions(["clipboard-read", "clipboard-write"]);
  const form = aStep("form", "google-form");
  const later = { ...aStep("later", "webhook-trigger") };
  const workflow = await addPublished(database, "vikram", [form]);
  const tokenNow = async () => {
    const where = { workflowId: workflow.workflowId };
    return (await database.trigger.findFirstOrThrow({ where })).webhookToken;
  };
  await openPage(page, { ...workflow, steps: [form, later] });

  let panel = await openPanel(page, "WEBHOOK_TRIGGER_1");
  await expect(
    panel.getByText("Publish the workflow once to get its address."),
  ).toBeVisible();
  await save(panel);

  panel = await openPanel(page, "GOOGLE_FORM_1");
  const url = panel.getByLabel("Webhook URL", { exact: true });
  const old = await tokenNow();
  await expect(url).toHaveValue(new RegExp(`^https://[a-z.]+/.*${old}`));
  const steps = panel.getByRole("listitem");
  await expect(steps).toHaveCount(3);
  await panel.getByRole("button", { name: "Copy script" }).click();
  await expect.poll(() => clipboard(page)).toContain(await url.inputValue());

  await panel.getByRole("button", { name: "Make a new address" }).click();
  const question = page.getByRole("alertdialog");
  await expect(question).toContainText("stops working at once");
  await question.getByRole("button", { name: "Cancel" }).click();
  expect(await tokenNow()).toBe(old);
  await panel.getByRole("button", { name: "Make a new address" }).click();
  await question.getByRole("button", { name: "Make a new address" }).click();
  await expect(url).not.toHaveValue(new RegExp(old));
  const fresh = await tokenNow();
  await expect(url).toHaveValue(new RegExp(fresh));
  await expect(panel.locator("pre")).toContainText(fresh);
});

test("a trigger that watches something says why it is silent", async ({
  signedIn,
}) => {
  const page = await signedIn("dev");
  // No node of the app watches anything yet.
  await page.route("**/triggers/watch", (route) =>
    route.fulfill({
      json: {
        trigger: { webhook: null, failures: 3, error: "Sign in again" },
      },
    }),
  );
  await openPage(page, {
    steps: [aStep("watch", "watcher")],
    nodes: [
      {
        type: "watcher",
        version: 1,
        name: "Watcher",
        description: "",
        icon: "circle",
        isLatest: true,
        connection: null,
        start: "check",
        input: { type: "object", properties: {} },
        output: { type: "object", properties: {} },
      } as never,
    ],
  });
  const panel = await openPanel(page, "WATCHER_1");
  await expect(panel.getByRole("alert")).toContainText(
    "Sign in again It has failed 3 times in a row.",
  );
});

test("the routes of the panel keep to the person's own workspace", async ({
  signedIn,
  database,
  request,
}) => {
  const owner = await signedIn("lola");
  const stranger = await signedIn("zara");
  const form = aStep("form", "google-form");
  const workflow = await addPublished(database, "lola", [form]);
  await addRun(database, workflow, "form", [{ secret: "owner only" }]);
  const base = `${address}/api/workflows/${workflow.workflowId}`;
  const samples = `${base}/samples?step=form`;
  const trigger = `${base}/triggers/form`;

  const mine = await owner.request.get(samples);
  expect(await mine.json()).toEqual({
    given: {
      form: {
        fields: [{ path: "secret", name: "secret", example: "owner only" }],
        isTooLarge: false,
      },
    },
  });
  const before = await (await owner.request.get(trigger)).json();
  expect(before.trigger.webhook.address).toContain("https://");

  for (const answer of [
    await stranger.request.get(samples),
    await stranger.request.get(trigger),
    await stranger.request.post(trigger),
  ]) {
    expect(answer.status()).toBe(404);
    expect(await answer.text()).not.toContain("owner only");
  }
  expect(await (await owner.request.get(trigger)).json()).toEqual(before);

  // Signed out, every one of them sends the person to the login page.
  const times = `${address}/api/next-times?cron=0+9+*+*+*`;
  const check = `${address}/api/settings-check`;
  for (const path of [samples, trigger, times]) {
    const answer = await request.get(path, { maxRedirects: 0 });
    expect(answer.status(), path).toBe(307);
  }
  for (const path of [trigger, check]) {
    const answer = await request.post(path, { maxRedirects: 0 });
    expect(answer.status(), path).toBe(307);
  }

  const wrong = await owner.request.post(check, { data: "nonsense" });
  expect(wrong.status()).toBe(400);
  const never = await owner.request.get(
    `${address}/api/next-times?cron=0+0+31+2+*`,
  );
  expect(never.status()).toBe(400);
});

test("chips preserve text, selection, undo, clipboard and missing paths", async ({
  signedIn,
}) => {
  const page = await signedIn("chip-edit");
  await page.context().grantPermissions(["clipboard-read", "clipboard-write"]);
  await openPage(page, {
    steps: [
      { ...aStep("start", "webhook-trigger"), name: "Hook" },
      aStep("message", "format-text"),
    ],
  });
  const panel = await openPanel(page, "FORMAT_TEXT_1");
  const text = panel.getByLabel("Text", { exact: true });
  await text.pressSequentially("Hello @<Hook.body>@");
  const chip = text.locator("[data-reference]");
  await expect(chip).toHaveAttribute("data-missing", "false");
  await text.press("Backspace");
  await expectText(text, "Hello ");
  await text.press("Control+z");
  await expect(chip).toHaveCount(1);
  await text.press("Control+y");
  await expectText(text, "Hello ");
  await text.press("Control+z");
  await text.press("ArrowLeft");
  await text.press("Delete");
  await expectText(text, "Hello ");
  await text.press("Control+z");
  await text.press("End");
  await text.pressSequentially(", welcome");
  const message = "Hello @<Hook.body>@, welcome";
  await text.press("Control+a");
  await text.press("Control+c");
  await expect.poll(() => clipboard(page)).toBe(message);
  await text.fill("");
  await text.press("Control+v");
  await expectText(text, message);
  await expect(chip).toHaveCount(1);

  // A double-click marks the word, and keys take the whole chip, and only that.
  const name = chip.getByText("Hook");
  await name.dblclick();
  await text.press("Control+c");
  await expect.poll(() => clipboard(page)).toBe("@<Hook.body>@");
  await text.press("Backspace");
  await expectText(text, "Hello , welcome");
  await text.press("Control+z");
  await name.dblclick();
  await text.press("Control+x");
  await expectText(text, "Hello , welcome");
  await text.press("Control+v");
  await expectText(text, message);
  await name.dblclick();
  await text.pressSequentially("you");
  await expectText(text, "Hello you, welcome");
  await text.fill(message);

  await chip.getByRole("button").click();
  await expectText(text, "Hello , welcome");
  await text.fill("@<Gone.name>@ @<Hook.unknown>@");
  await expect(text.locator('[data-missing="true"]')).toHaveCount(2);
  await text.fill(message);

  // A cell of Excel ends with a line break, which a field of one line leaves out.
  await panel.getByRole("button", { name: "Options", exact: true }).click();
  const line = panel.getByLabel("If the result is empty");
  await line.focus();
  await page.evaluate('navigator.clipboard.writeText("Paid\\r\\n")');
  await line.press("Control+v");
  await expectText(line, "Paid");
  await panel
    .getByRole("dialog", { name: "Options" })
    .getByRole("button", { name: "Close" })
    .click();
  await save(panel);
  expect((await savedStep(page, "message")).settings).toMatchObject({
    text: "Hello @<start.body>@, welcome",
    ifEmpty: "Paid",
  });
});

test("search from Options returns to the field and Cancel discards edits", async ({
  signedIn,
}) => {
  const page = await signedIn("side-edit");
  await openPage(page, {
    steps: [
      aStep("start", "webhook-trigger"),
      aStep("message", "format-text", { text: "Before", change: "none" }),
    ],
  });
  const panel = await openPanel(page, "FORMAT_TEXT_1");
  const options = panel.getByRole("button", { name: "Options", exact: true });
  await options.click();
  const side = panel.getByRole("dialog", { name: "Options" });
  const field = side.getByLabel("If the result is empty");
  await side.getByRole("button", { name: "Select field" }).click();
  const picker = pickerOf(page);
  await expect(side).toBeHidden();
  const search = picker.getByLabel("Search fields");
  await search.fill("Request body");
  await search.press("Enter");
  await search.press("Enter");
  await expectText(field, "@<WEBHOOK_TRIGGER_1.body>@");
  await expect(field).toBeFocused();
  // The person goes on behind the chip.
  await page.keyboard.type(".");
  await expectText(field, "@<WEBHOOK_TRIGGER_1.body>@.");
  await page.keyboard.press("Escape");
  await expect(options).toBeFocused();
  await expect(options.getByTitle("Changed")).toBeVisible();
  await panel.getByRole("button", { name: "Cancel" }).click();
  await page.getByRole("button", { name: "Close without saving" }).click();
  expect((await savedStep(page, "message")).settings).toEqual({
    text: "Before",
    change: "none",
  });
});
