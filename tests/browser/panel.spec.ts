import type { Page } from "@playwright/test";
import type { JsonObject } from "@z8x/core/contracts";
import {
  addPublished,
  addRun,
  aStep,
  choose,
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
  await field.click();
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
  await expect(field).toHaveValue("Call @<GOOGLE_FORM_1.responses.Phone no.>@");
  await expect(field).toBeFocused();

  // With the mouse, into another field.
  const value = panel.getByLabel("Value", { exact: true });
  await value.click();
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
  await expect(value).toHaveValue("");
  await picker
    .getByRole("button", { name: "Back to the list of nodes" })
    .click();
  await picker.getByRole("button", { name: /CODE_1/ }).click();
  await expect(
    picker.getByText("The last output is too large to show here."),
  ).toBeVisible();
  await picker.getByRole("button", { name: /^Result/ }).click();
  await expect(value).toHaveValue("@<CODE_1.result>@");
  // An input cannot hold the line break of this question, so it shows a sign.
  await value.pressSequentially(" @<google_form_1.responses.bill");
  await value.press("Enter");
  await value.pressSequentially("!");
  await expect(value).toHaveValue(/Bill↵no\.>@!$/);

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
  const insert = panel.getByRole("button", {
    name: "Insert a field from upstream nodes",
  });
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
  await expect(values.getByLabel("Value of body")).toHaveValue(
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
  const rename = async (name: string) => {
    if (await panel.getByTitle("Click to rename").isVisible()) {
      await panel.getByTitle("Click to rename").click();
    }
    await panel.getByLabel("Node name").fill(name);
    await panel.getByLabel("Node name").press("Enter");
  };
  await rename("नाम");
  await expect(
    panel.getByText(
      "A name can have the letters A to Z, digits and _. Other letters cannot be used.",
    ),
  ).toBeVisible();
  await rename("START");
  await expect(
    panel.getByText("You can't name two nodes the same"),
  ).toBeVisible();
  // Escape ends only the renaming.
  await panel.getByLabel("Node name").press("Escape");
  await expect(panel.getByTitle("Click to rename")).toHaveText("FORMAT_TEXT_1");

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
  await expect(panel.getByLabel("Text", { exact: true })).toHaveValue("b");
  await close.click();
  await question.getByRole("button", { name: "Close without saving" }).click();
  await expect(panel).toBeHidden();
  expect((await savedStep(page, "one")).settings).toMatchObject({ text: "a" });
});

test("what is wrong is said under its field, and the panel stays open", async ({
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
  await expect(panel.getByRole("alert")).toContainText("You are signed out.");
  await expect(url).toHaveValue("https://example.com");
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
  await expect(field).toHaveValue("typed here");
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
  await panel.getByTitle("Click to rename").click();
  const name = panel.getByLabel("Node name");
  await name.fill("TAKEN");
  await panel.getByRole("button", { name: "Save" }).click();
  await expect(name).toBeFocused();
  await expect(panel.getByRole("alert")).toContainText("two nodes the same");
  await name.fill("FREE");
  await panel.getByRole("button", { name: "Save" }).click();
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

test("several options are added one by one, and a date gets another format", async ({
  signedIn,
}) => {
  const page = await signedIn("tagger");
  await openPage(page, {
    steps: [
      aStep("hook", "webhook-trigger"),
      aStep("is", "condition", {
        value: "@<hook.body.role>@",
        operator: "has_word",
        compareTo: "intern, @<hook.body.role>@",
      }),
      aStep("text", "format-text", {
        text: "@<hook.body.day>@",
        change: "lower",
        noDots: true,
      }),
    ],
  });
  const panel = await openPanel(page, "CONDITION_1");
  const value = panel.getByRole("textbox", { name: "Value" });
  const words = panel.getByRole("listitem");
  await expect(words).toHaveText(["intern", "@<WEBHOOK_TRIGGER_1.body.role>@"]);

  await value.fill("data science");
  await value.press("Enter");
  await value.pressSequentially("Intern,trainee,");
  await expect(value).toHaveValue("");
  await value.fill("graduate, ops");
  await panel.getByRole("button", { name: "Add the option" }).click();
  // Those that are there already are not added again.
  const added = ["data science", "trainee", "graduate", "ops"];
  await expect(words).toHaveText([
    "intern",
    "@<WEBHOOK_TRIGGER_1.body.role>@",
    ...added,
  ]);
  await value.fill("OPS");
  await value.press("Enter");
  await expect(panel.getByRole("alert")).toHaveText(
    "This option is already in the list.",
  );
  await value.fill("");
  await panel.getByRole("button", { name: /^Remove @</ }).click();
  await value.press("Backspace");
  await expect(words).toHaveCount(4);

  // A click on one changes it, in its place.
  await panel.getByRole("button", { name: "trainee", exact: true }).click();
  await expect(value).toHaveValue("trainee");
  await expect(value).toBeFocused();
  await value.fill("junior");
  await panel.getByRole("button", { name: "Update the option" }).click();
  await expect(value).toHaveValue("");
  await expect(words).toHaveText([
    "intern",
    "data science",
    "junior",
    "graduate",
  ]);
  // One that becomes a field takes in none of those after it.
  await panel.getByRole("button", { name: "junior", exact: true }).click();
  await value.fill("");
  await value.pressSequentially("@<");
  await expect(value).toHaveValue("@<");
  await expect(words).toHaveCount(4);
  await value.pressSequentially("web");
  await value.press("Enter");
  await panel.getByRole("button", { name: "Update the option" }).click();
  await expect(words).toHaveText([
    "intern",
    "data science",
    /^@<WEBHOOK_TRIGGER_1/,
    "graduate",
  ]);
  await panel.getByRole("button", { name: /^@<WEBHOOK/ }).click();
  await value.fill("junior");
  await panel.getByRole("button", { name: "Update the option" }).click();
  // A field from the picker is one as well, and what is typed is not lost.
  await value.pressSequentially("@<web");
  await value.press("Enter");
  await value.press("Escape");
  await value.fill("last one");
  await save(panel);
  expect((await savedStep(page, "is")).settings).toMatchObject({
    operator: "has_word",
    compareTo: "intern, data science, junior, graduate, last one",
  });

  // A long list starts with a few of them.
  await openPanel(page, "CONDITION_1");
  await expect(panel.getByText("5 options")).toBeVisible();
  await value.fill("a, b, c,");
  await expect(words).toHaveCount(9);
  await panel.getByRole("button", { name: "Show fewer" }).click();
  await expect(words).toHaveCount(6);
  await expect(words.last()).toHaveText("+3 more");
  await save(panel);
  await openPanel(page, "CONDITION_1");
  await expect(words).toHaveCount(6);
  await panel.getByRole("button", { name: "+3 more" }).click();
  for (const name of ["a", "b", "c"]) {
    await panel.getByRole("button", { name: `Remove ${name}` }).click();
  }

  // Another question shows the same text in an ordinary field.
  await expect(words).toHaveCount(5);
  await choose(panel, "Operator", "Contains");
  await expect(words).toHaveCount(0);
  await expect(value).toHaveValue(/^intern, data science/);
  await panel.getByRole("button", { name: "Close", exact: true }).click();
  await page.getByRole("button", { name: "Close without saving" }).click();

  const text = await openPanel(page, "FORMAT_TEXT_1");
  const leaveOut = text.getByRole("button", {
    name: "Characters to leave out",
  });
  await expect(leaveOut).toBeVisible();
  await expect(text.getByText("→ Leave out dots")).toBeVisible();
  await choose(text, "Change", "Change the format of a date");
  await expect(leaveOut).toBeHidden();
  await choose(text, "Write it as", "31 January 2026");
  await choose(
    text,
    "A date such as 02/03/2026 is",
    "3 February, the month comes first",
  );
  await save(text);
  expect((await savedStep(page, "text")).settings).toMatchObject({
    change: "date",
    dateFormat: "d month yyyy",
    dateOrder: "month-first",
  });
});

test("a date is typed, picked in the calendar, or moves with the run", async ({
  signedIn,
}) => {
  const page = await signedIn("dated");
  // A Sunday, by the clocks of the browser.
  await page.clock.setFixedTime(new Date("2026-12-27T12:00:00"));
  await openPage(page, {
    steps: [
      aStep("hook", "webhook-trigger"),
      aStep("is", "condition", {
        value: "@<hook.body.day>@",
        operator: "before",
        compareTo: "31 Jan 2027",
      }),
    ],
  });
  const saved = async () => (await savedStep(page, "is")).settings.compareTo;
  const panel = await openPanel(page, "CONDITION_1");
  const value = panel.getByRole("textbox", { name: "Value" });
  await expect(value).toHaveValue("31 Jan 2027");
  await expect(panel.getByText("Fixed date · 31 January 2027")).toBeVisible();

  await value.fill("31/02/2027");
  await panel.getByRole("button", { name: "Save" }).click();
  await expect(value).toHaveAccessibleDescription(/^Enter a valid date/);
  await value.fill("2/3/2027");
  await expect(panel.getByText("Fixed date · 2 March 2027")).toBeVisible();
  await save(panel);
  expect(await saved()).toBe("2027-03-02");

  await openPanel(page, "CONDITION_1");
  await expect(value).toHaveValue("02/03/2027");
  const calendar = page.getByRole("dialog", { name: "Calendar" });
  await panel.getByRole("button", { name: "Pick a date" }).click();
  await expect(
    calendar.getByRole("button", { name: "2 March 2027", exact: true }),
  ).toHaveAttribute("aria-pressed", "true");
  await calendar.getByRole("button", { name: "Previous month" }).click();
  await expect(calendar.getByText("February 2027")).toBeVisible();
  await calendar
    .getByRole("button", { name: "1 February 2027", exact: true })
    .focus();
  await page.keyboard.press("ArrowUp");
  await page.keyboard.press("ArrowRight");
  await page.keyboard.press("Enter");
  await expect(calendar).toHaveCount(0);
  await expect(value).toHaveValue("26/01/2027");

  const ago = panel.getByRole("button", { name: "7 days ago" });
  await ago.click();
  await expect(ago).toHaveAttribute("aria-pressed", "true");
  await expect(value).toHaveValue("20/12/2026");
  await expect(panel.getByText("this means 20 December 2026")).toBeVisible();
  await save(panel);
  expect(await saved()).toBe("7 days ago");

  // Another number of days, and a field of an earlier step.
  await openPanel(page, "CONDITION_1");
  await expect(ago).toHaveAttribute("aria-pressed", "true");
  await value.fill("in 10 days");
  await expect(ago).toHaveAttribute("aria-pressed", "false");
  await expect(panel.getByText("this means 6 January 2027")).toBeVisible();
  await value.fill("");
  await panel.getByRole("button", { name: "Insert a field" }).last().click();
  await pickerOf(page)
    .getByRole("button", { name: /WEBHOOK/ })
    .click();
  await pickerOf(page)
    .getByRole("button", { name: /^Request body/ })
    .click();
  await expect(value).toHaveValue("@<WEBHOOK_TRIGGER_1.body>@");
  await save(panel);
  expect(await saved()).toBe("@<hook.body>@");
});

test("several problems are listed at the top, and lead to their fields", async ({
  signedIn,
}) => {
  const page = await signedIn("listed");
  await openPage(page, {
    steps: [
      aStep("hook", "webhook-trigger"),
      aStep("which", "switch", {
        cases: ["one", "two"].map((id) => ({ id, name: "" })),
      }),
    ],
  });
  const panel = await openPanel(page, "SWITCH_1");
  await panel.getByRole("button", { name: "Save" }).click();
  const list = panel.getByRole("alert");
  await expect(list).toContainText(/^Fix 2 problems before saving/);
  await expect(list).toBeInViewport();
  await list.getByRole("button").last().click();
  const last = panel.locator("[aria-invalid=true]").last();
  await expect(last).toBeFocused();
  await expect(last).toBeInViewport();
  await last.fill("Paid");
  // One that is left is only said below its field.
  await expect(list).toBeHidden();
  await expect(panel.getByText("Name each case")).toHaveCount(1);
});

test("a long line shows the names of its fields until somebody is in it", async ({
  signedIn,
}) => {
  const page = await signedIn("shorter");
  const day = "@<hook.body.customer.contact.address>@";
  await openPage(page, {
    steps: [
      aStep("hook", "webhook-trigger"),
      aStep("ask", "http-request", {
        method: "POST",
        url: `https://example.com/${day}`,
        headers: { short: "@<hook.id>@", long: day },
        body: { to: day },
      }),
    ],
  });
  const panel = await openPanel(page, "HTTP_REQUEST_1");
  const to = panel.getByLabel("Request Body: value 1");
  const short = panel.getByText("address", { exact: true });
  await expect(short.first()).toBeVisible();
  const before = await short.count();
  await to.click();
  // The caret is at the end, and never in the middle of a reference.
  await expect(short).toHaveCount(before - 1);
  await page.keyboard.type("!");
  await expect(to).toHaveValue(/address>@!$/);

  // The button writes where the person was.
  await to.press("Home");
  await panel.getByRole("button", { name: "Insert a field" }).nth(1).click();
  await expect(to).toBeFocused();
  await pickerOf(page)
    .getByRole("button", { name: /WEBHOOK/ })
    .click();
  await pickerOf(page)
    .getByRole("button", { name: /^Request body/ })
    .click();
  await expect(to).toHaveValue(/^@<WEBHOOK_TRIGGER_1\.body>@@<.*!$/);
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
