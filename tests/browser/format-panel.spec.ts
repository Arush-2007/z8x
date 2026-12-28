import type { Locator, Page } from "@playwright/test";
import type { JsonObject } from "@z8x/core/contracts";
import { LEADS, type PlayedGoogle, playGoogle } from "./google-page";
import {
  aStep,
  choose,
  openPage,
  openPanel,
  pickerOf,
  save,
  savedStep,
} from "./panels";
import { expect, test } from "./setup";

/** These tests know no types of a browser. */
type Selectable = { setSelectionRange(start: number, end: number): void };

const NAME = "GOOGLE_SHEETS_FORMAT_1";
const seen = {
  tab: "Asha's leads",
  spreadsheet: "Leads 2026",
  columns: ["Name", "Phone no.", "Status"],
  connectionId: "asha",
};
const plain = {
  textColour: "",
  bold: false,
  italic: false,
  strikethrough: false,
};
const matching = (name: string, compareTo: string, background: string) => ({
  name,
  rows: "matching",
  conditions: [
    {
      column: "Status",
      operator: "equals",
      compareTo,
      ignoreCase: false,
      asNumbers: false,
      ignoreCharacters: "",
    },
  ],
  columns: [],
  background,
  ...plain,
});
const RULES = [
  matching("Paid", "Paid", "#B8E3CE"),
  matching("Open", "Open", "#FDEAB2"),
  matching("Lost", "Lost", "#F4C7C3"),
];

async function setUp(
  page: Page,
  settings: JsonObject = {},
): Promise<{ google: PlayedGoogle; panel: Locator }> {
  const google = await playGoogle(page);
  await openPage(page, {
    steps: [
      aStep("hook", "webhook-trigger"),
      aStep("format", "google-sheets-format", settings),
    ],
  });
  const panel = await openPanel(page, NAME);
  // They start folded, so that the number formats below can be seen.
  if (Array.isArray(settings.rules) && settings.rules.length > 0) {
    await unfoldRules(panel);
  }
  return { google, panel };
}
/** Rules that need mending are open already. */
async function unfoldRules(panel: Locator) {
  const title = panel.getByRole("button", { name: /^Colour rules/ });
  await expect(title).toBeVisible();
  if ((await title.getAttribute("aria-expanded")) === "false") {
    await title.click();
  }
}
const onLeads = (...rules: JsonObject[]) => ({
  spreadsheetId: LEADS,
  sheetId: "0",
  seen,
  rules,
});
const titles = (panel: Locator) =>
  panel.getByRole("listitem").getByRole("button", { name: /^Edit / });
const order = (panel: Locator) =>
  titles(panel).evaluateAll((buttons) =>
    buttons.map((button) => button.getAttribute("aria-label")?.slice(5)),
  );
const saved = async (page: Page) =>
  (await savedStep(page, "format")).settings as { rules: JsonObject[] };

test("a person makes a rule, and what is missing is said first", async ({
  signedIn,
}) => {
  const page = await signedIn("rule-made");
  const { panel } = await setUp(page);
  await expect(panel.getByText("No rules yet")).toBeVisible();
  await expect(panel.getByRole("button", { name: "Add rule" })).toBeDisabled();

  await panel.getByRole("button", { name: /^Spreadsheet: / }).click();
  await page
    .frameLocator('iframe[title="Google Picker"]')
    .getByRole("button", { name: "Leads 2026" })
    .click();
  await choose(panel, "Tab", "Asha's leads");
  await panel.getByRole("button", { name: "Add rule" }).click();

  // The page of the rule stands in the place of the settings of the step.
  await expect(panel.getByRole("heading", { name: "New rule" })).toBeVisible();
  await expect(panel.getByLabel("Rule name (optional)")).toBeFocused();
  await expect(panel.getByRole("combobox", { name: "Tab" })).toBeHidden();
  await expect(
    panel.getByRole("button", { name: "Save", exact: true }),
  ).toBeHidden();
  await panel.getByRole("button", { name: "Add rule" }).click();
  await expect(
    page.getByRole("form").getByText("Add a condition, or choose"),
  ).toBeVisible();
  await expect(
    page.getByRole("form").getByText("Choose a colour, or how the text looks"),
  ).toBeVisible();

  await panel.getByLabel("Rule name (optional)").fill("Is new");
  // A rule cannot hold a value of an earlier step, so none is offered.
  await expect(pickerOf(page)).toBeHidden();
  await panel.getByRole("button", { name: "Add condition" }).click();
  await choose(panel, "Column", "Status");
  await panel.getByLabel("Value", { exact: true }).fill("New");
  await expect(pickerOf(page)).toBeHidden();
  await panel.getByRole("button", { name: /^Background/ }).click();
  await page.getByRole("button", { name: "Light blue" }).click();
  await panel.getByRole("button", { name: "Bold" }).click();
  await expect(panel.getByRole("button", { name: "Bold" })).toHaveAttribute(
    "aria-pressed",
    "true",
  );
  const cell = panel.getByRole("cell").first();
  await expect(cell).toHaveCSS("background-color", "rgb(202, 227, 255)");
  await expect(cell).toHaveCSS("font-weight", "700");
  await panel.getByRole("button", { name: "Add rule" }).click();

  await expect(panel.getByText("Status equals “New”")).toBeVisible();
  await expect(panel.getByRole("button", { name: "Add rule" })).toBeFocused();
  await save(panel);
  const { rules } = await saved(page);
  expect(rules).toEqual([
    {
      ...matching("Is new", "New", "#CAE3FF"),
      bold: true,
    },
  ]);
});

test("rules change places with the arrows and with the mouse", async ({
  signedIn,
}) => {
  const page = await signedIn("rule-moved");
  const { panel } = await setUp(page, onLeads(...RULES));
  await expect.poll(() => order(panel)).toEqual(["Paid", "Open", "Lost"]);
  await panel.getByRole("button", { name: "Move Paid down" }).click();
  await expect.poll(() => order(panel)).toEqual(["Open", "Paid", "Lost"]);
  await expect(
    panel.getByRole("button", { name: "Move Paid down" }),
  ).toBeFocused();
  await page.keyboard.press("Enter");
  await expect.poll(() => order(panel)).toEqual(["Open", "Lost", "Paid"]);
  // It is the last one now, so it can only go back up.
  await expect(
    panel.getByRole("button", { name: "Move Paid up" }),
  ).toBeFocused();
  await expect(panel.getByText("Paid is now rule 3 of 3")).toBeAttached();

  const drag = async (from: number, to: number) => {
    const handles = panel.locator("[data-handle]");
    const start = await handles.nth(from).boundingBox();
    const end = await handles.nth(to).boundingBox();
    if (!start || !end) throw new Error("The rules are not on the screen");
    const x = start.x + start.width / 2;
    await page.mouse.move(x, start.y + start.height / 2);
    await page.mouse.down();
    const past = to > from ? end.height * 0.9 : end.height * 0.1;
    await page.mouse.move(x, end.y + past, { steps: 6 });
    await page.mouse.up();
  };
  await drag(2, 0);
  await expect.poll(() => order(panel)).toEqual(["Paid", "Open", "Lost"]);
  await drag(0, 1);
  await expect.poll(() => order(panel)).toEqual(["Open", "Paid", "Lost"]);
  // A click on the handle moves nothing.
  await panel.locator("[data-handle]").first().click();
  await expect.poll(() => order(panel)).toEqual(["Open", "Paid", "Lost"]);

  await save(panel);
  expect((await saved(page)).rules).toEqual([RULES[1], RULES[0], RULES[2]]);
});

test("cancel gives the rule back, and a rule can be deleted", async ({
  signedIn,
}) => {
  const page = await signedIn("rule-undone");
  const { panel } = await setUp(page, onLeads(...RULES));
  await panel.getByRole("button", { name: "Edit Open" }).click();
  await expect(
    panel.getByRole("heading", { name: "Rule 2 of 3" }),
  ).toBeVisible();
  await panel.getByLabel("Rule name (optional)").fill("Other");
  await panel.getByRole("button", { name: "Clear style" }).click();
  await panel.getByRole("button", { name: "Save rule" }).click();
  await expect(
    page.getByRole("form").getByText("Choose a colour, or how the text looks"),
  ).toBeVisible();
  await panel.getByRole("button", { name: "Cancel" }).click();
  await expect.poll(() => order(panel)).toEqual(["Paid", "Open", "Lost"]);
  await expect(panel.getByRole("button", { name: "Edit Open" })).toBeFocused();
  await expect(panel.getByText("Fix the marked rules")).toBeHidden();

  // A new rule that is cancelled leaves nothing behind.
  await panel.getByRole("button", { name: "Add rule" }).click();
  await panel
    .getByRole("button", { name: "Colour rules", exact: true })
    .click();
  await expect(titles(panel)).toHaveCount(3);

  await panel.getByRole("button", { name: "Edit Lost" }).click();
  await panel.getByRole("button", { name: "Delete rule" }).click();
  const ask = page.getByRole("alertdialog");
  await ask.getByRole("button", { name: "Keep rule" }).click();
  await panel.getByRole("button", { name: "Delete rule" }).click();
  await ask.getByRole("button", { name: "Delete rule" }).click();
  await expect.poll(() => order(panel)).toEqual(["Paid", "Open"]);

  // Closing in the middle of a rule asks first.
  await panel.getByRole("button", { name: "Edit Paid" }).click();
  await panel.getByLabel("Rule name (optional)").fill("Typed");
  await page.keyboard.press("Escape");
  await page.getByRole("button", { name: "Keep editing" }).click();
  await expect(panel.getByLabel("Rule name (optional)")).toHaveValue("Typed");
  await panel.getByRole("button", { name: "Save rule" }).click();
  await save(panel);
  expect((await saved(page)).rules).toEqual([
    { ...RULES[0], name: "Typed" },
    RULES[1],
  ]);
});

test("a formula names columns, and any colour can be typed", async ({
  signedIn,
}) => {
  const page = await signedIn("rule-formula");
  const { panel } = await setUp(page, onLeads());
  await panel.getByRole("button", { name: "Add rule" }).click();
  await panel.getByRole("combobox", { name: "Which rows" }).click();
  await expect(page.getByText("Only the first row of the tab.")).toBeVisible();
  await page.getByRole("option", { name: /^Formula/ }).click();
  await expect(panel.getByRole("combobox", { name: "Which rows" })).toHaveText(
    "Formula",
  );
  const formula = panel.getByLabel("Formula", { exact: true });
  await formula.fill("LEN() > 0");
  await formula.evaluate((text) =>
    (text as unknown as Selectable).setSelectionRange(4, 4),
  );
  await panel.getByRole("button", { name: "Insert column" }).click();
  await page.getByRole("menuitem", { name: "Phone no." }).click();
  await expect(formula).toHaveValue("LEN([Phone no.]) > 0");
  await expect(formula).toBeFocused();
  await page.keyboard.type("&1");
  await expect(formula).toHaveValue("LEN([Phone no.]&1) > 0");

  await panel.getByRole("button", { name: /^Text colour/ }).click();
  await page.getByRole("button", { name: "Custom colour" }).click();
  await page.getByLabel("Hex colour").fill("#12G");
  await page.getByRole("button", { name: "Apply" }).click();
  await expect(page.getByText("Use # and six digits")).toBeVisible();
  await page.getByLabel("Hex colour").fill("#f4b953");
  await page.keyboard.press("Enter");
  await expect(
    panel.getByRole("button", { name: "Text colour: #F4B953" }),
  ).toBeVisible();
  await panel.getByRole("button", { name: "Add rule" }).click();
  await expect(panel.getByText("LEN(Phone no.&1) > 0")).toBeVisible();
  await save(panel);
  expect((await saved(page)).rules).toMatchObject([
    {
      rows: "formula",
      formula: "LEN([Phone no.]&1) > 0",
      textColour: "#F4B953",
    },
  ]);
});

test("a rule with a missing column is marked, and can be mended", async ({
  signedIn,
}) => {
  const page = await signedIn("rule-gone");
  const gone = matching("Paid", "Paid", "#B8E3CE");
  const [condition] = gone.conditions;
  const { panel } = await setUp(
    page,
    onLeads(
      { ...gone, conditions: [{ ...condition, column: "Amount" }] },
      ...RULES.slice(1),
    ),
  );
  await expect(
    panel.getByText("“Amount” is no longer in this tab"),
  ).toBeVisible();
  await expect(panel.getByText("Fix the marked rules")).toBeVisible();
  await panel.getByRole("button", { name: "Save", exact: true }).click();
  await expect(panel).toBeVisible();
  await panel.getByRole("button", { name: "Edit Paid" }).click();
  await choose(panel, "Column", "Status");
  await panel.getByRole("button", { name: "Save rule" }).click();
  await panel.getByRole("button", { name: "Preview rules" }).click();
  const preview = page.getByRole("dialog", { name: "Preview of the rules" });
  await expect(preview.getByRole("row")).toHaveCount(4);
  await preview.getByRole("button", { name: "Back to rules" }).click();
  await save(panel);
  expect((await saved(page)).rules).toEqual(RULES);
});

test("a rule has several conditions, and colours only some columns", async ({
  signedIn,
}) => {
  const page = await signedIn("rule-columns");
  const { panel } = await setUp(page, onLeads(...RULES.slice(0, 1)));
  await panel.getByRole("button", { name: "Edit Paid" }).click();
  await expect(panel.getByLabel("Rule name (optional)")).toBeVisible();
  await expect(
    panel.getByRole("button", { name: "Insert a field" }),
  ).toHaveCount(0);
  await panel.getByRole("button", { name: "Add condition" }).click();
  const second = panel.getByRole("group", { name: "Condition 2" });
  await panel.getByRole("button", { name: "Save rule" }).click();
  // Said below the condition that it is about.
  await expect(second.getByText("Choose a column")).toBeVisible();
  await expect(
    panel.getByRole("group", { name: "Condition 1" }).getByText("Choose a"),
  ).toBeHidden();
  await second.getByRole("combobox", { name: "Column" }).click();
  await page.getByRole("option", { name: "Phone no." }).click();
  const value = second.getByLabel("Value", { exact: true });
  const operator = second.getByRole("combobox", { name: "Operator" });
  await operator.click();
  await page.getByRole("option", { name: "Is before the date" }).click();
  await expect(value).toHaveAttribute("placeholder", "DD/MM/YYYY");
  await operator.click();
  await page.getByRole("option", { name: "Contains one of" }).click();
  // Enter adds the word, and does not save the rule.
  await value.fill("98");
  await value.press("Enter");
  await value.fill("99");
  await value.press("Enter");
  await expect(second.getByRole("listitem")).toHaveText(["98", "99"]);
  await operator.click();
  await page.getByRole("option", { name: "Greater than" }).click();
  await value.fill("many");
  await panel.getByRole("button", { name: "Save rule" }).click();
  await expect(second.getByText("Write a number")).toBeVisible();
  await value.fill("5");

  await panel
    .getByRole("button", { name: "Which columns: The whole row" })
    .click();
  const list = page.getByRole("dialog", { name: "Which columns" });
  await list.getByLabel("Name").check();
  await list.getByLabel("Status").check();
  await list.getByRole("button", { name: "Done" }).click();
  await expect(panel.getByText("2 of 3 columns")).toBeVisible();
  const cells = panel.getByRole("cell");
  await expect(cells.nth(0)).toHaveCSS(
    "background-color",
    "rgb(184, 227, 206)",
  );
  await expect(cells.nth(1)).toHaveCSS(
    "background-color",
    "rgb(255, 255, 255)",
  );
  await panel.getByRole("button", { name: "Save rule" }).click();
  await expect(
    panel.getByText("Status equals “Paid” and Phone no. > 5"),
  ).toBeVisible();
  await save(panel);
  expect((await saved(page)).rules).toMatchObject([
    {
      columns: ["Name", "Status"],
      conditions: [
        { column: "Status", compareTo: "Paid" },
        { column: "Phone no.", operator: "greater_than", compareTo: "5" },
      ],
    },
  ]);
});

test("a rule follows a column once somebody says that it was renamed", async ({
  signedIn,
}) => {
  const page = await signedIn("rule-renamed");
  const google = await playGoogle(page);
  const file = google.files[LEADS];
  const [tab] = file?.tabs ?? [];
  if (tab) tab.names = ["Name", "Mobile", "Status"];
  await openPage(page, {
    steps: [
      aStep(
        "format",
        "google-sheets-format",
        onLeads({
          ...matching("", "", "#B8E3CE"),
          rows: "formula",
          formula: "[Phone no.] > 0",
        }),
      ),
    ],
  });
  const panel = await openPanel(page, NAME);
  await expect(panel.getByText("is now “Mobile”")).toBeVisible();
  await unfoldRules(panel);
  await expect(panel.getByText("Phone no. > 0")).toBeVisible();
  await panel.getByRole("button", { name: "Yes, it was renamed" }).click();
  // Only the red message had kept the list open.
  await unfoldRules(panel);
  await expect(panel.getByText("Mobile > 0")).toBeVisible();
  // Going back from the page of the rule keeps the new name.
  await panel.getByRole("button", { name: /^Edit / }).click();
  await panel.getByRole("button", { name: "Cancel" }).click();
  await expect(panel.getByText("Mobile > 0")).toBeVisible();
  await save(panel);
  expect((await saved(page)).rules).toMatchObject([
    { formula: "[Mobile] > 0" },
  ]);
});

test("number formats show what Google will make of a number", async ({
  signedIn,
}) => {
  const page = await signedIn("numbers-shown");
  const { panel } = await setUp(page, onLeads(...RULES));
  await expect(panel.getByText("No number formats yet")).toBeVisible();
  const add = panel.getByRole("button", { name: "Add format" });
  await add.click();
  await add.click();
  const first = panel.getByRole("group", { name: "Format 1" });
  const second = panel.getByRole("group", { name: "Format 2" });
  await panel.getByRole("button", { name: "Save", exact: true }).click();
  await expect(first.getByText("Choose at least one column")).toBeVisible();

  await first.getByRole("button", { name: /^Columns/ }).click();
  const list = page.getByRole("dialog", { name: "Columns" });
  await list.getByLabel("Name").check();
  await list.getByLabel("Status").check();
  await expect(list.getByText("2 selected")).toBeVisible();
  await list.getByRole("button", { name: "Done" }).click();
  await second.getByRole("button", { name: /^Columns/ }).click();
  await expect(list.getByLabel("Status")).toBeDisabled();
  await expect(list.getByText("Already used")).toHaveCount(2);
  await list.getByLabel("Phone no.").check();
  await list.getByRole("button", { name: "Done" }).click();
  await choose(second, "Show as", "Number with a unit");
  await second.getByLabel("Unit").fill("km");
  // Neither a unit nor a rule can hold a value of an earlier step.
  await expect(
    panel.getByRole("button", { name: "Insert a field" }),
  ).toHaveCount(0);

  const shown = panel.getByRole("region", { name: "In the sheet" });
  const result = (n: number) =>
    shown.getByRole("status", { name: `Example ${n}: result` });
  await expect(result(1)).toHaveText("₹ 1,69,614");
  await expect(result(2)).toHaveText("1,69,614 km");
  await choose(first, "Show as", "Rupees and paise");
  await expect(result(1)).toHaveText("₹ 1,69,614.25");
  await shown.getByLabel("Example 1", { exact: true }).fill("500");
  await expect(result(1)).toHaveText("₹ 500.00");

  await first.getByRole("button", { name: "Remove format 1" }).click();
  await save(panel);
  expect((await savedStep(page, "format")).settings.numberFormats).toEqual([
    { columns: ["Phone no."], showAs: "unit", unit: "km" },
  ]);
});
