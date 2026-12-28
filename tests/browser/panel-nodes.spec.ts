import type { Locator, Page } from "@playwright/test";
import type { JsonObject } from "@z8x/core/contracts";
import {
  defineNode,
  describeNodes,
  nodeList,
  shown,
  z,
} from "@z8x/core/node-format";
import { nodes } from "@z8x/nodes";
import type {
  LoginChoice,
  SavedChoice,
  ShownLogin,
} from "../../apps/web/credentials/shown-logins";
import { problemsWith } from "../../apps/web/editor/panel/check";
import { LEADS, playGoogle } from "./google-page";
import {
  aStep,
  choose,
  filledIn,
  openPage,
  openPanel,
  save,
  savedStep,
} from "./panels";
import { expect, test } from "./setup";

async function fillTab(panel: Locator) {
  await panel.getByRole("button", { name: "Spreadsheet: none chosen" }).click();
  await panel
    .page()
    .frameLocator('iframe[title="Google Picker"]')
    .getByRole("button", { name: "Leads 2026" })
    .click();
  await choose(panel, "Tab", "Asha's leads");
  await expect(panel.getByText("3 columns")).toBeVisible();
}

/** In the window with one line for each column. */
async function fillColumn(panel: Locator, column: string, value: string) {
  await panel.getByRole("button", { name: /configure columns/ }).click();
  const all = panel.page().getByRole("dialog", { name: /columns/i });
  await all.getByLabel(column, { exact: true }).fill(value);
  await all.getByRole("button", { name: "Done" }).click();
  await expect(all).toBeHidden();
}

/** How a person fills in each node, and what that must save. */
const filled: Record<
  string,
  { fill: (panel: Locator) => Promise<void>; settings: JsonObject }
> = {
  ai: {
    async fill(panel) {
      await choose(panel, "Model", "Better writing");
      await panel.getByLabel("AI role").fill("You are kind.");
      await panel
        .getByLabel("Operation")
        .fill("Thank @<WEBHOOK_TRIGGER_1.body.name>@");
    },
    settings: {
      model: "better",
      role: "You are kind.",
      prompt: "Thank @<hook.body.name>@",
    },
  },
  approval: {
    async fill(panel) {
      await panel.getByLabel("Question", { exact: true }).fill("Send it?");
      await panel
        .getByLabel("Text to approve")
        .fill("Dear @<WEBHOOK_TRIGGER_1.body.name>@");
      await panel.getByLabel("Days to answer").fill("2");
    },
    settings: {
      question: "Send it?",
      text: "Dear @<hook.body.name>@",
      days: 2,
    },
  },
  calculator: {
    async fill(panel) {
      const formula = panel.getByRole("textbox", { name: "Expression" });
      await formula.fill("2 * (3 + 4)");
      await panel.getByRole("button", { name: "÷" }).click();
      await panel.getByRole("button", { name: "7", exact: true }).click();
      await expect(formula).toHaveValue("2 * (3 + 4) / 7");
    },
    settings: { formula: "2 * (3 + 4) / 7" },
  },
  code: {
    fill: (panel) =>
      panel.getByRole("textbox", { name: "Code" }).fill("return 1;"),
    settings: { code: "return 1;" },
  },
  "combine-items": {
    async fill(panel) {
      await panel.getByLabel("Line", { exact: true }).fill("- one");
      await panel.getByLabel("Before the lines").fill("Orders:");
      await panel.getByLabel("After the lines").fill("Bye");
      await panel.getByLabel("Between the lines").fill("");
    },
    settings: {
      line: "- one",
      separator: "",
      before: "Orders:",
      after: "Bye",
    },
  },
  condition: {
    async fill(panel) {
      await panel
        .getByLabel("Field", { exact: true })
        .fill("@<WEBHOOK_TRIGGER_1.body.state>@");
      await panel.getByLabel("Value", { exact: true }).fill("un-paid");
      await panel.getByRole("button", { name: "Restraints" }).click();
      await panel.getByRole("switch", { name: "Ignore case" }).click();
      await panel.getByLabel("Neglect characters").fill("- ");
      // It has no number to compare, so this setting goes, and is not saved.
      await expect(panel.getByLabel("Compare as number")).toBeVisible();
      await choose(panel, "Operator", "Contains");
      await expect(panel.getByLabel("Compare as number")).toBeHidden();
    },
    settings: {
      value: "@<hook.body.state>@",
      operator: "contains",
      compareTo: "un-paid",
      ignoreCase: true,
      ignoreCharacters: "- ",
    },
  },
  "format-text": {
    async fill(panel) {
      await panel.getByRole("button", { name: "Add value" }).click();
      await panel.getByLabel("Name", { exact: true }).fill("VEHICLE NO");
      await panel
        .getByLabel("Text", { exact: true })
        .fill("RJ-@<WEBHOOK_TRIGGER_1.body.number>@");
      await expect(panel.getByLabel("Date format")).toBeHidden();
      await choose(panel, "Keep only", "A date");
      await expect(panel.getByLabel("Date format")).toBeVisible();
      await choose(panel, "Keep only", "Everything");
      await choose(panel, "Letters", "UPPER CASE");
      await panel.getByRole("button", { name: "Underscores" }).click();
      await expect(panel.getByLabel("Other characters")).toBeHidden();
      await panel.getByRole("button", { name: "Other…" }).click();
      await panel.getByLabel("Other characters").fill("()");
      await expect(panel.getByLabel("If it does not fit")).toBeDisabled();
      await choose(panel, "Must be", "Only letters and digits");
      await choose(panel, "If it does not fit", "Leave it empty");
      await panel.getByRole("button", { name: "More options" }).click();
      await panel.getByLabel("Find").fill("a");
      await panel.getByLabel("Replace with").fill("b");
      await panel.getByLabel("Text if the result is empty").fill("none");
      await panel.getByRole("button", { name: "Add value" }).click();
      await expect(
        panel.getByRole("button", { name: "Edit VEHICLE NO" }),
      ).toBeVisible();
    },
    settings: {
      values: [
        {
          id: expect.stringMatching(/\S/),
          name: "VEHICLE NO",
          text: "RJ-@<hook.body.number>@",
          keep: "everything",
          letters: "upper",
          leaveOut: ["underscores", "other"],
          otherCharacters: "()",
          mustBe: "letters-digits",
          ifUnfit: "empty",
          find: "a",
          replaceWith: "b",
          ifEmpty: "none",
        },
      ],
    } as unknown as JsonObject,
  },
  "gmail-send": {
    async fill(panel) {
      await panel.getByRole("button", { name: "Add recipient" }).click();
      await panel
        .getByLabel("Recipient 1", { exact: true })
        .fill("@<WEBHOOK_TRIGGER_1.body.email>@");
      await panel.getByRole("button", { name: "Add recipient" }).click();
      await panel
        .getByLabel("Recipient 2", { exact: true })
        .fill("hr@example.com");
      await panel.getByLabel("Subject").fill("New internship");
      await panel
        .getByLabel("Body")
        .fill("Hi @<WEBHOOK_TRIGGER_1.body.name>@,\nhave a look");
    },
    settings: {
      to: ["@<hook.body.email>@", "hr@example.com"],
      subject: "New internship",
      body: "Hi @<hook.body.name>@,\nhave a look",
    },
  },
  "google-form": { fill: async () => {}, settings: {} },
  "google-sheets-add": {
    async fill(panel) {
      await fillTab(panel);
      await choose(panel, "Position", "Under group");
      await choose(panel, "Column", "Status");
      await panel.getByLabel("Value", { exact: true }).fill("New");
      await fillColumn(panel, "Phone no.", "@<WEBHOOK_TRIGGER_1.body.phone>@");
      await panel.getByRole("button", { name: "Add column" }).click();
      const numbering = panel.getByRole("group", { name: "Number the row" });
      await choose(numbering, "Column", "Name");
      await numbering.getByLabel("First number").fill("1800");
    },
    settings: {
      spreadsheetId: LEADS,
      sheetId: "0",
      position: "under-group",
      conditions: [{ column: "Status", operator: "equals", compareTo: "New" }],
      emptyRowAbove: false,
      values: { "Phone no.": "@<hook.body.phone>@" },
      numbering: [{ column: "Name", first: "1800" }],
    },
  },
  "google-sheets-delete": {
    async fill(panel) {
      await fillTab(panel);
      await choose(panel, "Column", "Status");
      await panel.getByLabel("Value", { exact: true }).fill("Lost");
      await choose(panel, "When several rows fit", "Delete all of them");
    },
    settings: {
      spreadsheetId: LEADS,
      sheetId: "0",
      conditions: [{ column: "Status", operator: "equals", compareTo: "Lost" }],
      ifSeveral: "all",
      closeGap: false,
    },
  },
  "google-sheets-find": {
    async fill(panel) {
      await fillTab(panel);
      await choose(panel, "Column", "Status");
      await panel.getByLabel("Value", { exact: true }).fill("New");
      await choose(
        panel,
        "When several rows fit",
        "Take the one with the highest number",
      );
      await choose(panel, "Highest number in", "Phone no.");
    },
    settings: {
      spreadsheetId: LEADS,
      sheetId: "0",
      conditions: [{ column: "Status", operator: "equals", compareTo: "New" }],
      take: "highest",
      highestIn: "Phone no.",
    },
  },
  "google-sheets-format": {
    async fill(panel) {
      await fillTab(panel);
      await panel.getByRole("button", { name: "Add rule" }).click();
      await panel.getByLabel("Rule name (optional)").fill("Is new");
      await choose(panel, "Which rows", "Every row");
      await panel.getByRole("button", { name: "Italic" }).click();
      await panel.getByRole("button", { name: "Add rule" }).click();
      await expect(
        panel.getByRole("button", { name: "Edit Is new" }),
      ).toBeVisible();
      await panel.getByRole("button", { name: "Add format" }).click();
      await panel.getByRole("button", { name: /^Columns/ }).click();
      const list = panel.page().getByRole("dialog", { name: "Columns" });
      await list.getByRole("checkbox", { name: "Status" }).click();
      await list.getByRole("button", { name: "Done" }).click();
      await expect(list).toBeHidden();
      await expect(panel.getByLabel("Unit")).toBeHidden();
      await choose(panel, "Show as", "Number with a unit");
      await panel.getByLabel("Unit").fill("km");
    },
    settings: {
      spreadsheetId: LEADS,
      sheetId: "0",
      rules: [{ name: "Is new", rows: "every", italic: true }],
      numberFormats: [{ columns: ["Status"], showAs: "unit", unit: "km" }],
    },
  },
  "google-sheets-read": {
    fill: fillTab,
    settings: { spreadsheetId: LEADS, sheetId: "0" },
  },
  "google-sheets-trigger": {
    async fill(panel) {
      await fillTab(panel);
      await choose(panel, "Start when a row is", "Changed");
      await panel
        .getByRole("button", { name: "Only changes in these columns: Every" })
        .click();
      const list = panel.page().getByRole("dialog", { name: /^Only changes/ });
      await list.getByRole("checkbox", { name: "Status" }).click();
      await list.getByRole("button", { name: "Done" }).click();
      await expect(list).toBeHidden();
    },
    settings: {
      spreadsheetId: LEADS,
      sheetId: "0",
      on: "changed",
      columns: ["Status"],
    },
  },
  "google-sheets-update": {
    async fill(panel) {
      await fillTab(panel);
      await panel
        .getByLabel("Row number")
        .fill("@<WEBHOOK_TRIGGER_1.body.row>@");
      await choose(panel, "Column", "Name");
      await panel.getByLabel("Value", { exact: true }).fill("Asha");
      await fillColumn(panel, "Status", "Called");
    },
    settings: {
      spreadsheetId: LEADS,
      sheetId: "0",
      rowNumber: "@<hook.body.row>@",
      conditions: [{ column: "Name", operator: "equals", compareTo: "Asha" }],
      values: { Status: "Called" },
    },
  },
  "http-request": {
    async fill(panel) {
      await choose(panel, "Method", "POST");
      await panel.getByLabel("Endpoint URL").fill("https://example.com/bills");
      await panel.getByRole("button", { name: "Request Body: add" }).click();
      await panel.getByLabel("Request Body: name 1").fill("amount");
      await panel
        .getByLabel("Request Body: value 1")
        .fill("@<WEBHOOK_TRIGGER_1.body.amount>@");
      await panel.getByLabel("Timeout (seconds)").fill("60");
      await panel.getByRole("button", { name: "More options" }).click();
      await panel.getByRole("button", { name: "Headers: add" }).click();
      await panel.getByLabel("Headers: name 1").fill("X-Shop");
      await panel.getByLabel("Headers: value 1").fill("42");
      await panel
        .getByRole("button", { name: "Query parameters: add" })
        .click();
      await panel.getByLabel("Query parameters: name 1").fill("page");
      await panel.getByLabel("Query parameters: value 1").fill("2");
      await panel.getByRole("button", { name: "Add field" }).click();
      await panel.getByLabel("Field 1", { exact: true }).fill("amount");
    },
    settings: {
      method: "POST",
      url: "https://example.com/bills",
      body: { amount: "@<hook.body.amount>@" },
      timeoutSeconds: 60,
      query: { page: "2" },
      headers: { "X-Shop": "42" },
      numberFields: ["amount"],
    },
  },
  "manual-trigger": { fill: async () => {}, settings: {} },
  remember: {
    fill: (panel) =>
      panel
        .getByLabel("What makes an item the same")
        .fill("@<WEBHOOK_TRIGGER_1.body.id>@"),
    settings: { key: "@<hook.body.id>@" },
  },
  "schedule-trigger": {
    async fill(panel) {
      await panel.getByRole("radio", { name: "Every week" }).click();
      await choose(panel, "Day", "Friday");
      await panel.getByLabel("Hour", { exact: true }).fill("17");
      await panel.getByLabel("Minute", { exact: true }).fill("30");
      await choose(panel, "Timezone", "Asia/Dubai");
      await expect(panel.getByText("Next runs (Asia/Dubai):")).toBeVisible();
      await expect(panel.getByText(/^Fri, .*05:30 PM$/)).toHaveCount(3);
    },
    settings: { cron: "30 17 * * 5", timeZone: "Asia/Dubai" },
  },
  "separate-items": {
    fill: (panel) =>
      panel
        .getByLabel("List", { exact: true })
        .fill("@<WEBHOOK_TRIGGER_1.body.orders>@"),
    settings: { list: "@<hook.body.orders>@" },
  },
  "split-into-runs": { fill: async () => {}, settings: {} },
  switch: {
    async fill(panel) {
      await panel.getByRole("button", { name: "Add case" }).click();
      await panel.getByLabel("Name", { exact: true }).first().fill("Paid");
      await panel.getByLabel("Name", { exact: true }).last().fill("Late");
      for (const side of ["Field", "Value"]) {
        const both = panel.getByLabel(side, { exact: true });
        await both.first().fill("a");
        await both.last().fill("b");
      }
    },
    settings: {
      cases: ["Paid", "Late"].map((name, index) => ({
        id: expect.stringMatching(/\S/),
        name,
        value: "ab"[index],
        operator: "equals",
        compareTo: "ab"[index],
      })),
    } as unknown as JsonObject,
  },
  wait: {
    async fill(panel) {
      await panel.getByLabel("How long").fill("3");
      await choose(panel, "Unit", "Hours");
      await choose(panel, "Wait", "Until a date");
      await expect(panel.getByLabel("How long")).toBeHidden();
      await panel.getByLabel("Date and time").fill("2027-01-31 09:30");
      await choose(panel, "Timezone", "Asia/Dubai");
    },
    settings: {
      mode: "until",
      date: "2027-01-31 09:30",
      timeZone: "Asia/Dubai",
    },
  },
  "webhook-trigger": {
    fill: (panel) =>
      panel.getByRole("switch", { name: "Require a signature" }).click(),
    settings: { checkSignature: true },
  },
};

test("every node can be filled in, saved and opened again", async ({
  signedIn,
}) => {
  test.slow();
  // A folder lists its newest version first.
  const newest = new Map(
    nodes.all.toReversed().map((node) => [node.type, node]),
  );
  expect(Object.keys(filled).sort()).toEqual([...newest.keys()].sort());
  const page = await signedIn("farah");
  await playGoogle(page);
  await page.route("**/api/connections*app=ai*", (route) =>
    route.fulfill({
      json: {
        login: { ...google, app: "ai", kind: "key" },
        saved: [account("asha")],
      },
    }),
  );
  const steps = [...newest.values()]
    .map(({ type, version }) => ({ ...aStep(`id-${type}`, type), version }))
    .filter(({ type }) => type !== "webhook-trigger");
  await openPage(page, {
    steps: [aStep("hook", "webhook-trigger"), ...steps],
  });

  for (const [type, { fill, settings }] of Object.entries(filled)) {
    await test.step(type, async () => {
      const { id, name } = aStep(
        type === "webhook-trigger" ? "hook" : `id-${type}`,
        type,
      );
      const panel = await openPanel(page, name);
      await fill(panel);
      const seen = await filledIn(panel);
      await save(panel);
      const saved = await savedStep(page, id);
      expect(saved.settings).toMatchObject(settings);

      await openPanel(page, name);
      // The settings of an app show once its accounts are known.
      await expect(async () => {
        expect(await filledIn(panel)).toEqual(seen);
      }).toPass({ timeout: 5_000 });
      await save(panel);
      expect(await savedStep(page, id)).toEqual(saved);
    });
  }
});

const text = (title: string) =>
  z
    .string(`Fill in ${title}`)
    .min(1, `Fill in ${title}`)
    .meta(shown({ title, field: { kind: "text" } }));

/** Not in the app. It has every kind of setting there is. */
const madeUp = defineNode({
  type: "made-up",
  version: 1,
  name: "Made up",
  description: "Only for tests",
  icon: "circle",
  input: z
    .object({
      short: text("Short text"),
      long: z
        .string()
        .meta(shown({ title: "Long text", field: { kind: "long-text" } })),
      count: z
        .number("Give a number")
        .meta(shown({ title: "Count", field: { kind: "number" } })),
      sure: z
        .boolean()
        .default(false)
        .meta(shown({ title: "Sure", field: { kind: "yes-no" } })),
      why: z
        .string()
        .optional()
        .meta(
          shown({
            title: "Why",
            field: {
              kind: "text",
              showWhen: { setting: "sure", values: [true] },
            },
          }),
        ),
      pairs: z
        .record(z.string(), z.string())
        .optional()
        .meta(shown({ title: "Pairs", field: { kind: "name-and-value" } })),
      size: z.enum(["s", "l"]).meta(
        shown({
          title: "Size",
          field: { kind: "choice", names: { s: "Small", l: "Large" } },
        }),
      ),
      cron: z
        .string()
        .meta(shown({ title: "Cron", field: { kind: "schedule" } })),
      zone: z
        .string()
        .optional()
        .meta(shown({ title: "Zone", field: { kind: "time-zone" } })),
      data: z.json().meta(shown({ title: "Data", field: { kind: "json" } })),
      people: z
        .array(z.object({ id: z.string(), called: text("Called") }))
        .meta(
          shown({
            title: "People",
            field: { kind: "list", itemName: "person", idSetting: "id" },
          }),
        ),
      program: z
        .string()
        .meta(shown({ title: "Program", field: { kind: "code" } })),
      sum: z
        .string()
        .optional()
        .meta(
          shown({ title: "Sum", field: { kind: "formula", group: "More" } }),
        ),
    })
    .describe("Has everything."),
  output: z.object({}),
  neverFilled: ["program", "sum"],
  sideEffect: "none",
  run: ({ items }) => ({ items: items.map((item) => item.output({})) }),
});

/** Not in the app either. It needs an account. */
const withAccount = defineNode({
  type: "with-account",
  version: 1,
  name: "With account",
  description: "Only for tests",
  icon: "circle",
  connection: { app: "google", scopes: ["sheets.read"] },
  input: z.object({ short: text("Short text") }).describe("Needs an account."),
  output: z.object({}),
  sideEffect: "none",
  run: ({ items }) => ({ items: items.map((item) => item.output({})) }),
});

const madeUpNodes = describeNodes(
  nodeList({ "made-up": madeUp, "with-account": withAccount }),
);

test("a node that nobody has seen before gets a panel that works", async ({
  signedIn,
}) => {
  test.slow();
  const page = await signedIn("hana");
  // The web app has no such node, so its route is played with the same check.
  await page.route("**/api/settings-check", async (route) => {
    const { settings } = route.request().postDataJSON();
    await route.fulfill({ json: { problems: problemsWith(madeUp, settings) } });
  });
  await openPage(page, {
    steps: [aStep("made", "made-up")],
    nodes: madeUpNodes,
  });
  const panel = await openPanel(page, "MADE_UP_1");
  await panel.getByLabel("Short text").fill("a");
  await panel.getByLabel("Long text").fill("b\nc");
  await panel.getByLabel("Count").fill("2.5");
  await expect(panel.getByLabel("Why")).toBeHidden();
  await panel.getByRole("switch", { name: "Sure" }).click();
  await panel.getByLabel("Why").fill("so");
  await panel.getByRole("button", { name: "Pairs: add" }).click();
  await panel.getByLabel("Pairs: name 1").fill("x");
  await panel.getByLabel("Pairs: value 1").fill("y");
  await choose(panel, "Size", "Large");
  await panel.getByRole("radio", { name: "Advanced (cron)" }).click();
  await panel.getByLabel("Cron", { exact: true }).fill("*/5 * * * *");
  await choose(panel, "Zone", "Asia/Dubai");
  await panel.getByRole("radio", { name: "Text", exact: true }).click();
  await panel.getByRole("textbox", { name: "Data" }).fill('{"a": [1, true]}');
  await panel.getByRole("button", { name: "Add person" }).click();
  await panel.getByLabel("Called").fill("Asha");
  await panel.getByRole("textbox", { name: "Program" }).fill("return 1;");
  await panel.getByRole("button", { name: "More" }).click();
  await panel.getByRole("textbox", { name: "Sum" }).fill("1 + 1");
  const seen = await filledIn(panel);
  await save(panel);
  const { settings } = await savedStep(page, "made");
  expect(settings).toEqual({
    short: "a",
    long: "b\nc",
    count: 2.5,
    sure: true,
    why: "so",
    pairs: { x: "y" },
    size: "l",
    cron: "*/5 * * * *",
    zone: "Asia/Dubai",
    // A text stays a text, as the body of a web request does.
    data: '{"a": [1, true]}',
    people: [{ id: expect.any(String), called: "Asha" }],
    program: "return 1;",
    sum: "1 + 1",
  });

  await openPanel(page, "MADE_UP_1");
  expect(await filledIn(panel)).toEqual(seen);
  // A hidden setting keeps nothing.
  await panel.getByRole("switch", { name: "Sure" }).click();
  await save(panel);
  const { why: _, ...others } = settings;
  expect((await savedStep(page, "made")).settings).toEqual({
    ...others,
    sure: false,
  });
});

/** The web app has no such app yet, so its answers are played. */
async function playAccounts(page: Page, choice: LoginChoice) {
  await page.route("**/api/connections*", async (route) => {
    const request = route.request();
    if (request.method() === "GET") return route.fulfill({ json: choice });
    const { typed, connectionId } = request.postDataJSON();
    if (typed.token === "wrong") {
      return route.fulfill({ json: { problem: "Google did not accept it." } });
    }
    const id = connectionId ?? "new-one";
    const old = choice.saved.find((login) => login.id === id);
    if (old) old.isRefused = false;
    else choice.saved.push(account(id));
    return route.fulfill({ json: { id } });
  });
}

const account = (id: string, change: Partial<SavedChoice> = {}) => ({
  id,
  name: `${id}@example.com`,
  accountName: `${id}@example.com`,
  scopes: ["sheets.read"],
  isRefused: false,
  ...change,
});

const google = {
  app: "google",
  name: "Google",
  icon: "globe",
  description: "",
  kind: "app",
  isAvailable: true,
  browser: null,
  ways: [],
  scopeNames: { "sheets.read": "Read your spreadsheets" },
  hasOwnName: true,
} satisfies ShownLogin;

const openLonely = async (
  page: Page,
  choice: LoginChoice,
  connectionId: string | null = null,
) => {
  await playAccounts(page, choice);
  await page.route("**/api/settings-check", (route) =>
    route.fulfill({ json: { problems: [] } }),
  );
  await openPage(page, {
    steps: [
      { ...aStep("lonely", "with-account", { short: "a" }), connectionId },
    ],
    nodes: madeUpNodes,
  });
  return openPanel(page, "WITH_ACCOUNT_1");
};

/** Where the browser was sent to log in. */
async function leaving(page: Page, click: () => Promise<void>) {
  await page.route("**/connections/start*", (route) =>
    route.fulfill({ body: "The app" }),
  );
  await click();
  await expect(page.getByText("The app")).toBeVisible();
  return Object.fromEntries(new URL(page.url()).searchParams);
}

test("a step without its account has one button, and leaves for the app", async ({
  signedIn,
}) => {
  const page = await signedIn("isha");
  const panel = await openLonely(page, { login: google, saved: [] });
  const button = panel.getByRole("button", {
    name: "Log in to Google or create an account",
  });
  await expect(button).toBeVisible();
  await expect(panel.getByLabel("Short text")).toBeHidden();
  await expect(panel.getByRole("button", { name: "Save" })).toBeHidden();
  expect(await leaving(page, () => button.click())).toEqual({
    app: "google",
    workflow: "00000000-0000-0000-0000-000000000000",
    step: "lonely",
    type: "with-account",
    version: "1",
  });
});

test("the only account is chosen already, and is no change by itself", async ({
  signedIn,
}) => {
  const page = await signedIn("pooja");
  const choice: LoginChoice = { login: google, saved: [account("asha")] };
  const panel = await openLonely(page, choice);
  const accounts = panel.getByRole("combobox", { name: "Account" });
  await expect(accounts).toHaveText("asha@example.com");
  await panel.getByRole("button", { name: "Close" }).click();
  await expect(panel).toBeHidden();

  await openPanel(page, "WITH_ACCOUNT_1");
  await save(panel);
  expect((await savedStep(page, "lonely")).connectionId).toBe("asha");

  // Something typed would be lost by going to the app.
  await openPanel(page, "WITH_ACCOUNT_1");
  await panel.getByLabel("Short text").fill("changed");
  await accounts.click();
  await page.getByRole("option", { name: "Use another…" }).click();
  await page.getByRole("button", { name: "Keep editing" }).click();
  await expect(panel.getByLabel("Short text")).toHaveValue("changed");
  await accounts.click();
  await page.getByRole("option", { name: "Use another…" }).click();
  await leaving(page, () =>
    page.getByRole("button", { name: "Log in without saving" }).click(),
  );
});

test("of several accounts one is chosen before the settings show", async ({
  signedIn,
}) => {
  const page = await signedIn("deepa");
  const panel = await openLonely(page, {
    login: google,
    saved: [
      account("asha", { scopes: [] }),
      account("ben", { isRefused: true }),
      account("carla"),
    ],
  });
  await expect(panel.getByText("Choose an account")).toBeVisible();
  await expect(panel.getByLabel("Short text")).toBeHidden();

  await choose(panel, "Account", "asha@example.com");
  await expect(panel.getByLabel("Short text")).toBeVisible();
  await expect(panel.getByRole("alert")).toContainText(
    "Allow Guideboard to read your spreadsheets.",
  );
  await expect(panel.getByRole("button", { name: "Allow" })).toBeVisible();
  await choose(panel, "Account", "ben@example.com");
  await expect(panel.getByText("Google refused this connection")).toBeVisible();
  await expect(panel.getByRole("button", { name: "Reconnect" })).toBeVisible();
  await choose(panel, "Account", "carla@example.com");
  await expect(panel.getByRole("button", { name: "Allow" })).toBeHidden();
  await save(panel);
  expect((await savedStep(page, "lonely")).connectionId).toBe("carla");
});

test("back from the app, the step names what other steps now lack", async ({
  signedIn,
}) => {
  const page = await signedIn("leela");
  await playAccounts(page, {
    login: {
      ...google,
      scopeNames: { ...google.scopeNames, "mail.send": "Send emails" },
    },
    saved: [account("asha")],
  });
  const step = aStep("lonely", "with-account", { short: "a" });
  await openPage(page, {
    steps: [{ ...step, connectionId: "asha" }],
    nodes: madeUpNodes,
    returned: {
      stepId: "lonely",
      connectionId: "asha",
      answer: null,
      missing: "sheets.read mail.send <b>",
    },
  });
  const panel = await openPanel(page, "WITH_ACCOUNT_1");
  await expect(panel.getByRole("alert")).toContainText(
    "you did not allow: Send emails. Workflows that need this",
  );
});

test("an app with keys takes one in the panel, and a new one for an old one", async ({
  signedIn,
}) => {
  const page = await signedIn("mohan");
  const choice: LoginChoice = {
    login: {
      ...google,
      kind: "key",
      ways: [
        {
          id: "key",
          name: "Key",
          fields: [{ name: "token", title: "Google key", isSecret: true }],
          page: { url: "https://example.com/keys", how: "Make a key there." },
        },
      ],
    },
    saved: [],
  };
  const panel = await openLonely(page, choice, "deleted");
  await expect(panel.getByText("no longer exists")).toBeVisible();
  await expect(panel.getByText("Make a key there.")).toBeVisible();
  await expect(
    panel.getByRole("link", { name: "Get your key at Google" }),
  ).toHaveAttribute("href", "https://example.com/keys");
  await expect(panel.getByLabel("Short text")).toBeHidden();
  await panel.getByLabel("Google key").fill("wrong");
  await panel.getByRole("button", { name: "Save login" }).click();
  await expect(panel.getByText("Google did not accept it.")).toBeVisible();
  await panel.getByLabel("Google key").fill("right");
  await panel.getByRole("button", { name: "Save login" }).click();
  await expect(panel.getByRole("combobox", { name: "Account" })).toHaveText(
    "new-one@example.com",
  );
  await save(panel);
  expect((await savedStep(page, "lonely")).connectionId).toBe("new-one");

  for (const login of choice.saved) login.isRefused = true;
  await openPanel(page, "WITH_ACCOUNT_1");
  await panel.getByRole("button", { name: "Replace the key" }).click();
  await panel.getByLabel("Google key").fill("newer");
  await panel.getByRole("button", { name: "Replace the key" }).click();
  await expect(panel.getByText("refused this key")).toBeHidden();
  await save(panel);
  expect((await savedStep(page, "lonely")).connectionId).toBe("new-one");
});
