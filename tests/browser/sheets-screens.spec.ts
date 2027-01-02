import type { Locator } from "@playwright/test";
import { chosen, playGoogle } from "./google-page";
import {
  aStep,
  choose,
  expectText,
  openOptions,
  openPage,
  openPanel,
  pickerOf,
  save,
  savedStep,
  side,
  textbox,
} from "./panels";
import { expect, test } from "./setup";

const NAME = "GOOGLE_SHEETS_1";
const done = (card: Locator) =>
  card.getByRole("button", { name: "Done" }).click();
/** What a line of Options says. */
const line = (options: Locator, card: string) =>
  options.getByRole("button", { name: card });

test("each line of Options says what its card holds", async ({ signedIn }) => {
  const page = await signedIn("options");
  await playGoogle(page);
  const values = { Status: "New", "Phone no.": "98" };
  await openPage(page, {
    steps: [aStep("add", "google-sheets", { ...chosen, values })],
  });
  const panel = await openPanel(page, NAME);
  await openOptions(panel);
  const options = side(panel, "Options");
  await expect(line(options, "Under group")).toBeHidden();
  await choose(options, "Position", "Under group");
  await expect(line(options, "Under group")).toContainText("Add a condition");

  await line(options, "Under group").click();
  const group = side(panel, "Under group");
  await choose(group, "Column", "Status");
  await textbox(group, "Value").fill("New");
  await choose(group, "Insert row", "After every match");
  const warning = group.getByText("their number doubles each time");
  await expect(warning).toBeVisible();
  await textbox(group, "Value").fill("Old");
  await expect(warning).toBeHidden();
  // Escape goes one step back, and never closes the whole panel at once.
  await page.keyboard.press("Escape");
  await expect(group).toBeHidden();
  await expect(line(options, "Under group")).toContainText("Status equals Old");

  await line(options, "Number the row").click();
  const number = side(panel, "Number the row");
  await number.getByRole("button", { name: "Add column" }).click();
  await choose(number, "Column", "Name");
  await textbox(number, "First number").fill("0009");
  await expect(number.getByText("0009 › 0010 › 0011 …")).toBeVisible();
  await done(number);
  await expect(line(options, "Number the row")).toContainText("Name");

  await expect(line(options, "Duplicates")).toContainText("Always add");
  await line(options, "Duplicates").click();
  const duplicates = side(panel, "Duplicates");
  await duplicates.getByRole("radio", { name: "Skip duplicate" }).click();
  await duplicates.getByRole("button", { name: "Back to Options" }).click();

  // What is missing opens the card in which it is.
  await panel.getByRole("button", { name: "Save", exact: true }).click();
  await expect(
    duplicates.getByText("Choose the column to compare"),
  ).toBeVisible();
  await choose(duplicates, "Match by", "Phone no.");
  await done(duplicates);
  await expect(line(options, "Duplicates")).toContainText("Skip · Phone no.");

  const numbered = panel.getByText("Auto-number");
  await expect(numbered).toBeVisible();
  await expect(textbox(panel, "Name")).toBeHidden();
  await expect(panel.getByText("3 of 3")).toBeVisible();
  await save(panel);
  expect((await savedStep(page, "add")).settings).toMatchObject({
    position: "under-group",
    groupConditions: [{ column: "Status", compareTo: "Old" }],
    insertAfter: "every",
    serialNumbers: [{ column: "Name", start: "0009" }],
    ifThere: "skip",
    matchBy: "Phone no.",
    values,
  });
});

test("a column that is gone pops up, also where it is set in a closed card", async ({
  signedIn,
}) => {
  const page = await signedIn("gone-in-card");
  const google = await playGoogle(page);
  const [leads, old] = google.files[chosen.spreadsheetId]?.tabs ?? [];
  if (!leads || !old) throw new Error("No tab");
  old.above = [["Leads of last year"]];
  leads.above = [leads.names];
  leads.names = ["Name", "98", "New"];
  await openPage(page, {
    steps: [
      aStep("add", "google-sheets", {
        ...chosen,
        values: { Name: "Asha" },
        serialNumbers: [{ column: "Status", start: "1" }],
      }),
    ],
  });
  const panel = await openPanel(page, NAME);
  await expect(panel.getByText("2 of 3")).toBeVisible();
  const popUp = page.getByRole("alert");
  const shown = page.locator('[data-slot="problem-box"]');
  await openOptions(panel);
  const options = side(panel, "Options");
  await textbox(options, "Heading row").fill("2");
  const problem = "Column “Status” not found in row 2";
  await expect(popUp).toHaveText(problem);
  const numbers = line(options, "Number the row");
  const at = async (of: Locator) => (await of.boundingBox())?.y ?? 0;
  expect((await at(popUp)) - (await at(numbers))).toBeLessThan(60);

  await numbers.click();
  const number = side(panel, "Number the row");
  await expect(popUp).toHaveText(problem);
  await choose(number, "Column", "New");
  await expect(shown).toBeHidden();
  await done(number);
  await options.getByRole("button", { name: "Close options" }).click();

  // Another tab can lack it too, while Options is closed.
  await choose(panel, "Tab", "Old");
  await expect(popUp).toHaveText("Column “New” not found in row 2");
  const button = panel.getByRole("button", { name: "Options", exact: true });
  await expect(button).toHaveAccessibleDescription(/“New” not found/);
  await panel.getByRole("button", { name: "Save", exact: true }).click();
  await expect(number).toBeVisible();
  await expect(popUp).toHaveText("Column “New” not found in row 2");
});

test("fields without a column become new columns, and the preview shows the row", async ({
  signedIn,
}) => {
  const page = await signedIn("creates");
  const google = await playGoogle(page);
  await openPage(page, {
    steps: [
      aStep("find", "google-sheets", { action: "find", ...chosen }),
      { ...aStep("add", "google-sheets", chosen), name: "ADD_ROW" },
    ],
  });
  const panel = await openPanel(page, "ADD_ROW");
  await panel.getByRole("button", { name: "Auto-map" }).click();
  const autoMap = side(panel, "Auto-map");
  await expect(autoMap.getByText("3 matches")).toBeVisible();
  await expect(autoMap.getByText("2 unmatched fields")).toBeVisible();
  await autoMap.getByRole("radio", { name: "Create columns" }).click();
  await autoMap.getByRole("checkbox", { name: "What happened" }).click();
  await autoMap.getByRole("button", { name: "Apply" }).click();

  await expect(panel.getByText("4 of 4")).toBeVisible();
  const created = panel.getByRole("button", { name: /^Remove the new column/ });
  await expect(created).toHaveCount(1);
  const number = textbox(panel, "Row number");
  await expectText(number, "@<GOOGLE_SHEETS_1.rowNumber>@");

  await panel.getByRole("button", { name: "Preview" }).click();
  const preview = page.getByRole("dialog", { name: "Preview" });
  await expect(preview.getByRole("columnheader")).toHaveText([
    /Name$/,
    /Phone no\.$/,
    /Status$/,
    /Row number$/,
  ]);
  await expect(preview.getByRole("cell").last()).toContainText("Row number");
  await preview.getByRole("button", { name: "Close preview" }).click();
  await save(panel);
  expect((await savedStep(page, "add")).settings).toMatchObject({
    newColumns: ["Row number"],
    values: { "Row number": "@<find.rowNumber>@" },
  });

  // After the first run the tab has the column, so it is a column like the others.
  google.files[chosen.spreadsheetId]?.tabs[0]?.names.push("Row number");
  await openPanel(page, "ADD_ROW");
  await expect(number).toBeVisible();
  await expect(created).toBeHidden();
  await expect(panel.getByText("4 of 4")).toBeVisible();
});

test("formats are made in cards, sorted and removed", async ({ signedIn }) => {
  const page = await signedIn("formats");
  await playGoogle(page);
  const rows = (kind: string) => ({ rows: kind, bold: true });
  await openPage(page, {
    steps: [
      aStep("format", "google-sheets", {
        action: "format",
        ...chosen,
        rowFormats: [rows("heading"), rows("every")],
      }),
    ],
  });
  const panel = await openPanel(page, NAME);
  await panel.getByRole("button", { name: "Add column" }).click();
  const column = side(panel, "Format columns");
  await choose(column, "Column", "Phone no.");
  await choose(column, "Type", "Unit");
  await choose(column, "Show as", "Decimal number");
  await textbox(column, "Unit").fill("km");
  await column.getByRole("button", { name: "Bold" }).click();
  await column.getByRole("button", { name: "Text colour: None" }).click();
  await page.getByRole("button", { name: "Blue", exact: true }).click();
  const example = column.getByText("169.50 km");
  await expect(example).toHaveCSS("color", "rgb(23, 78, 166)");
  await expect(example).toHaveCSS("font-weight", "700");
  await done(column);
  await expect(column).toBeHidden();
  const inList = panel.getByRole("button", { name: /^Phone no\./ });
  await expect(inList).toContainText("169.50 km");

  // With the keyboard, and then with the mouse.
  const list = panel.getByRole("group", { name: "Format rows" });
  const lines = list.getByRole("listitem");
  await expect(lines).toContainText(["Heading row", "Every row"]);
  await list
    .getByRole("button", { name: "Move row 1", exact: true })
    .press("ArrowDown");
  await expect(lines).toContainText(["Every row", "Heading row"]);
  await list.getByRole("button", { name: "Add row" }).click();
  const row = side(panel, "Format rows");
  await choose(row, "Which rows", "Rows that match");
  await choose(row, "Column", "Status");
  await textbox(row, "Value").fill("New");
  await row.getByRole("button", { name: "Italic" }).click();
  await row.getByRole("button", { name: "Add column" }).click();
  await choose(row, "Column 1", "Name");
  await done(row);
  await expect(lines.last()).toContainText("Status equals New");
  const drag = async (from: number, to: number) => {
    await lines.last().scrollIntoViewIfNeeded();
    const places = await Promise.all(
      [from, to].map((row) =>
        list
          .getByRole("button", { name: `Move row ${row}`, exact: true })
          .boundingBox(),
      ),
    );
    const [start, end] = places.map((box) => {
      if (!box) throw new Error("The row is not in sight");
      return [box.x + box.width / 2, box.y + box.height / 2] as const;
    });
    if (!start || !end) return;
    await page.mouse.move(...start);
    await page.mouse.down();
    await page.mouse.move(...end, { steps: 8 });
    await page.mouse.up();
  };
  const [every, heading, matching] = [
    "Every row",
    "Heading row",
    "Status equals New",
  ];
  await drag(1, 3);
  await expect(lines).toContainText([heading, matching, every]);
  await drag(2, 1);
  await expect(lines).toContainText([matching, heading, every]);
  await list.getByRole("button", { name: "Remove row 3" }).click();
  await save(panel);
  expect((await savedStep(page, "format")).settings).toMatchObject({
    columnFormats: [
      {
        column: "Phone no.",
        type: "unit",
        numbersAs: "decimal",
        unit: "km",
        bold: true,
        textColour: "#174EA6",
      },
    ],
    rowFormats: [
      {
        rows: "matching",
        conditions: [{ column: "Status", compareTo: "New" }],
        italic: true,
        columns: ["Name"],
      },
      { rows: "heading", bold: true },
    ],
  });
});

test("Calculate has its lines as drawn, and the next step gets the results", async ({
  signedIn,
}) => {
  const page = await signedIn("calculates");
  const google = await playGoogle(page);
  const columns = ["VEHICLE NUMBER", "TOTAL AMOUNT", "PAID AMOUNT"];
  const seen = { ...chosen.seen, columns };
  const tab = google.files[chosen.spreadsheetId]?.tabs[0];
  if (!tab) throw new Error("No tab");
  tab.names = columns;
  await openPage(page, {
    steps: [
      aStep("sum", "google-sheets", { action: "find", ...chosen, seen }),
      aStep("text", "format-text", {}),
    ],
  });
  const panel = await openPanel(page, NAME);
  await choose(panel, "Action", "Calculate");
  const line = (n: number) =>
    panel.getByRole("group", { name: `Calculation ${n}`, exact: true });
  const remove = panel.getByRole("button", { name: /^Remove calculation/ });
  await expect(line(1)).toBeVisible();
  await expect(remove).toBeHidden();
  await choose(line(1), "Column", "TOTAL AMOUNT");
  await panel.getByRole("button", { name: "Add calculation" }).click();
  await expect(remove).toHaveCount(2);
  await choose(line(2), "Column", "TOTAL AMOUNT");
  await panel.getByRole("button", { name: "Save", exact: true }).click();
  await expect(page.getByRole("alert")).toHaveText(
    "“Total of TOTAL AMOUNT” is calculated already",
  );
  await choose(line(2), "Calculation", "Average");

  const each = panel.getByRole("combobox", { name: "One result for each" });
  await expect(each).toHaveText("All rows together");
  await choose(panel, "One result for each", "VEHICLE NUMBER");
  await choose(panel, "One result for each", "All rows together");
  await choose(panel, "One result for each", "VEHICLE NUMBER");
  await save(panel);
  expect((await savedStep(page, "sum")).settings).toEqual({
    ...chosen,
    seen,
    headingRow: 1,
    action: "calculate",
    onlyConditions: [],
    calculations: [
      { how: "total", column: "TOTAL AMOUNT" },
      { how: "average", column: "TOTAL AMOUNT" },
    ],
    eachOf: "VEHICLE NUMBER",
  });

  const next = await openPanel(page, "FORMAT_TEXT_1");
  await next.getByRole("button", { name: "Field" }).first().click();
  const picker = pickerOf(page);
  await picker.getByRole("button", { name: /Calculate/ }).click();
  await expect(picker.getByRole("listitem")).toHaveText([
    "VEHICLE NUMBER",
    "Total of TOTAL AMOUNT",
    "Average of TOTAL AMOUNT",
    "Number of rows",
  ]);
});
