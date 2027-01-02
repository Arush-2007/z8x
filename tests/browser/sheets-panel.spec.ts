import type { Locator, Page } from "@playwright/test";
import {
  BILLS,
  chosen,
  FILES,
  googleChoice,
  LEADS,
  type PlayedGoogle,
  playGoogle,
} from "./google-page";
import {
  addPublished,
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
import { addWorkflow, draftOf, expect, test } from "./setup";

const hook = aStep("hook", "webhook-trigger");
const finding = aStep("read", "google-sheets", { action: "find", ...chosen });

const RED = "oklch(0.6368 0.2078 25.3313)";

const inPicker = (page: Page) =>
  page.frameLocator('iframe[title="Google Picker"]');
const spreadsheet = (panel: Locator) =>
  panel.getByRole("button", { name: /^Spreadsheet: / });

const tab = (panel: Locator) => panel.getByRole("combobox", { name: "Tab" });
const expectRead = (panel: Locator) =>
  expect(tab(panel)).toHaveAttribute("aria-busy", "false");
/** In the list of tabs, for a step that does not show every column. */
const reload = (panel: Locator) => choose(panel, "Tab", "Reload columns");

/**
 * Opens a step whose tab was read before. What was saved is on the screen a moment
 * before the tab is read again, so this waits for that.
 */
async function openAndRead(page: Page, name: string): Promise<Locator> {
  const read = page.waitForResponse("**/api/tables");
  const panel = await openPanel(page, name);
  await read;
  await expectRead(panel);
  return panel;
}

async function pickFile(page: Page, panel: Locator, name: string) {
  await spreadsheet(panel).click();
  await inPicker(page).getByRole("button", { name }).click();
  await expect(spreadsheet(panel)).toHaveText(name);
}

const fileList = (page: Page) =>
  page.getByRole("menu", { name: "Spreadsheet" });

/** For a step in a workflow that already uses other spreadsheets. */
async function openGoogle(page: Page, panel: Locator) {
  await spreadsheet(panel).click();
  await fileList(page)
    .getByRole("menuitem", { name: "Choose another from Google Drive" })
    .click();
}

async function setUp(
  page: Page,
  ...steps: ReturnType<typeof aStep>[]
): Promise<PlayedGoogle> {
  const google = await playGoogle(page);
  await openPage(page, { steps });
  return google;
}

test("a person picks a spreadsheet, a tab and what goes into its columns", async ({
  signedIn,
}) => {
  const page = await signedIn("sheet");
  const google = await setUp(
    page,
    hook,
    aStep("find", "google-sheets", { action: "find", ...chosen }),
    { ...aStep("add", "google-sheets"), name: "ADD_ROW" },
  );
  const panel = await openPanel(page, "ADD_ROW");
  await expect(panel.getByText("Pick a spreadsheet and tab")).toBeVisible();
  await expect(panel.getByRole("combobox", { name: "Tab" })).toBeDisabled();
  await panel.getByRole("button", { name: "Save" }).click();
  await expect(panel.getByText("Choose a spreadsheet")).toBeVisible();
  await expect(panel.getByText("Choose a tab")).toBeVisible();

  // Google's window belongs to another website, and keeps what is typed there.
  await openGoogle(page, panel);
  const search = inPicker(page).getByLabel("Search");
  // The frame takes a click only once Chromium has drawn it.
  await expect(async () => {
    await search.click();
    await expect(search).toBeFocused({ timeout: 500 });
  }).toPass();
  await page.keyboard.type("leads");
  await expect(search).toHaveValue("leads");
  await inPicker(page).getByRole("heading").click();
  await expect(panel).toBeVisible();
  // Google also tells of things that are no answer.
  await search.evaluate('parent.postMessage({ action: "viewUpdated" }, "*")');
  await inPicker(page).getByRole("button", { name: "Leads 2026" }).click();
  await expect(spreadsheet(panel)).toHaveText("Leads 2026");
  await expect(page.locator(".picker-dialog")).toHaveCount(0);
  await expect(panel.getByText("Choose a spreadsheet")).toBeHidden();

  // The tab with a chart has no rows.
  await panel.getByRole("combobox", { name: "Tab" }).click();
  await expect(page.getByRole("option")).toHaveText([
    "Asha's leads",
    "Old",
    "Reload columns",
  ]);
  await page.getByRole("option", { name: "Asha's leads" }).click();
  await expect(panel.getByText("0 of 3")).toBeVisible();

  await textbox(panel, "Status").fill("New");
  await panel.getByRole("button", { name: "Auto-map" }).click();
  // The columns of an earlier step are known before anything has run.
  const autoMap = side(panel, "Auto-map");
  await expect(autoMap.getByText("2 matches")).toBeVisible();
  await expect(autoMap.getByText("Name, Phone no.")).toBeVisible();
  await autoMap.getByRole("button", { name: "Apply" }).click();
  await expect(autoMap).toBeHidden();
  await expectText(textbox(panel, "Name"), "@<GOOGLE_SHEETS_1.row.Name>@");
  await expectText(textbox(panel, "Status"), "New");
  const phone = textbox(panel, "Phone no.");
  await phone.fill("");
  await phone.pressSequentially("@<google_sheets_1");
  await expect(
    pickerOf(page).getByTitle("@<GOOGLE_SHEETS_1.row.Phone no.>@"),
  ).toBeVisible();
  await phone.fill("");
  await expect(panel.getByText("2 of 3")).toBeVisible();
  await save(panel);

  expect((await savedStep(page, "add")).settings).toEqual({
    action: "add",
    headingRow: 1,
    position: "bottom",
    serialNumbers: [],
    ifThere: "add",
    newColumns: [],
    spreadsheetId: LEADS,
    sheetId: "0",
    seen: chosen.seen,
    // The one without a value is left out.
    values: { Name: "@<find.row.Name>@", Status: "New" },
  });
  expect(google.asked.logins).toEqual([
    expect.objectContaining({
      client_id: "123-ours.apps.googleusercontent.com",
      scope: FILES,
      login_hint: "asha@example.com",
      prompt: "",
    }),
  ]);
  expect(google.asked.pickers).toEqual([
    {
      // The number of our project. Without it, Google opens no file for us.
      appId: "123",
      key: "key-1",
      token: "token-of-asha@example.com",
      title: "Choose a spreadsheet",
      feature: "drives",
      views: [
        "spreadsheets application/vnd.google-apps.spreadsheet list",
        "spreadsheets application/vnd.google-apps.spreadsheet list drives",
      ],
    },
  ]);

  // It opens again, and reads with the saved login. Nobody logs in again.
  google.asked.tables = [];
  await openPanel(page, "ADD_ROW");
  await expect(panel.getByRole("combobox", { name: "Tab" })).toHaveText(
    "Asha's leads",
  );
  await expect(panel.getByText("2 of 3")).toBeVisible();
  await expect
    .poll(() => google.asked.tables)
    .toEqual([
      {
        type: "google-sheets",
        version: 1,
        connectionId: "asha",
        file: LEADS,
        tab: "0",
        headingRow: 1,
      },
    ]);
  expect(google.asked.logins).toHaveLength(1);

  // Another spreadsheet has other columns. What was filled in stays in sight.
  await pickFile(page, panel, "Bills");
  await expect(panel.getByRole("combobox", { name: "Tab" })).toHaveText("All");
  await expect(panel.getByText("Name missing")).toBeVisible();
  await expect(panel.getByText("Status missing")).toBeVisible();
  await panel.getByRole("button", { name: "Save" }).click();
  await expect(
    panel.getByText("Column “Status” not found in row 1").first(),
  ).toBeVisible();
  await panel.getByRole("button", { name: "Remove Name" }).click();
  await choose(panel, "New column for Status", "Amount");
  await save(panel);
  expect((await savedStep(page, "add")).settings).toMatchObject({
    spreadsheetId: BILLS,
    sheetId: "0",
    values: { Amount: "New" },
  });
});

test("the columns come from the row that is said to name them", async ({
  signedIn,
}) => {
  const page = await signedIn("heading");
  const google = await setUp(page, finding);
  const leads = google.files[LEADS]?.tabs[0];
  if (!leads) throw new Error("No tab");
  leads.above = [["Leads of the year"], []];
  leads.names = ["No.", "Phone no.", "City", "Status"];

  const panel = await openPanel(page, "GOOGLE_SHEETS_1");
  await panel.getByRole("button", { name: "Add condition" }).click();
  const column = panel.getByRole("combobox", { name: "Column", exact: true });
  await column.click();
  await expect(page.getByRole("option")).toHaveText(["Leads of the year"]);
  await page.keyboard.press("Escape");
  google.asked.tables = [];
  await openOptions(panel);
  const row = textbox(panel, "Heading row");
  // Row 13 is asked for once, and row 1 not at all.
  await row.fill("");
  await row.pressSequentially("13");
  await expect(panel.getByText("Column headers missing")).toBeVisible();
  expect(google.asked.tables).toMatchObject([{ headingRow: 13 }]);
  // Nothing else can be set before the names are found.
  await expect(panel.getByRole("button", { name: "Save" })).toBeDisabled();
  await expect(panel.getByRole("button", { name: "Options" })).toBeHidden();

  await panel.getByRole("button", { name: "Higher heading row" }).click();
  await expect(row).toHaveValue("14");
  await row.fill("3");
  await choose(panel, "Column", "City");
  await panel.getByLabel("Value", { exact: true }).fill("Pune");
  await save(panel);
  expect((await savedStep(page, "read")).settings).toMatchObject({
    headingRow: 3,
    seen: { columns: ["No.", "Phone no.", "City", "Status"] },
  });
});

test("another heading row says at once which chosen columns it does not have", async ({
  signedIn,
}) => {
  const page = await signedIn("wrong-heading");
  const google = await setUp(
    page,
    aStep("find", "google-sheets", {
      action: "find",
      ...chosen,
      findConditions: [
        { column: "Status", operator: "equals", compareTo: "New" },
      ],
    }),
  );
  const leads = google.files[LEADS]?.tabs[0];
  if (!leads) throw new Error("No tab");
  // Below the names stands a row like every other.
  leads.above = [leads.names];
  leads.names = ["Asha", "98", "New"];
  const panel = await openPanel(page, "GOOGLE_SHEETS_1");
  const column = panel.getByRole("combobox", { name: "Column", exact: true });
  await expect(column).toHaveText("Status");
  await expect(column).toBeEnabled();

  let answer = () => {};
  const isHeld = new Promise<void>((done) => {
    answer = done;
  });
  await page.route("**/api/tables", async (route) => {
    await isHeld;
    await route.fallback();
  });
  await openOptions(panel);
  const row = textbox(panel, "Heading row");
  await row.fill("2");
  // Until the new names are there, nobody can choose one of the old.
  await expect(column).toBeDisabled();
  await expect(column).toHaveText("Status");
  const popUp = page.getByRole("alert");
  await expect(popUp).toBeHidden();

  answer();
  await expect(popUp).toHaveText("Column “Status” not found in row 2");
  await expect(column).toHaveText("Status (not found)");
  await expect(column).toHaveAccessibleDescription(
    "Column “Status” not found in row 2",
  );
  await expect(column).toHaveCSS("border-top-color", RED);
  const field = await column.boundingBox();
  const box = await popUp.boundingBox();
  if (!field || !box) throw new Error("Nothing to see");
  expect(Math.abs(box.y - field.y - field.height)).toBeLessThan(12);

  // It goes when the person goes on, and comes back at the field.
  await panel.getByText("Match all conditions").click();
  const shown = page.locator('[data-slot="problem-box"]');
  await expect(shown).toBeHidden();
  await column.hover();
  await expect(shown).toHaveText("Column “Status” not found in row 2");
  await panel.getByRole("button", { name: "Save", exact: true }).click();
  await expect(popUp).toBeVisible();

  await openOptions(panel);
  await row.fill("1");
  await expect(column).toHaveText("Status");
  await expect(shown).toBeHidden();
  await save(panel);
});

test("each action has settings of its own, and only those are saved", async ({
  signedIn,
}) => {
  const page = await signedIn("actions");
  await setUp(
    page,
    aStep("sheet", "google-sheets", { ...chosen, values: { Status: "New" } }),
  );
  const panel = await openPanel(page, "GOOGLE_SHEETS_1");
  await openOptions(panel);
  const position = panel.getByRole("combobox", { name: "Position" });
  await expect(position).toBeVisible();
  await choose(panel, "Action", "Delete Row");
  await openOptions(panel);
  await expect(textbox(panel, "Heading row")).toBeVisible();
  await expect(position).toBeHidden();
  // What all actions share stays.
  await expect(spreadsheet(panel)).toHaveText("Leads 2026");
  await choose(panel, "Column", "Status");
  await panel.getByLabel("Value", { exact: true }).fill("Paid");
  await save(panel);
  const { settings } = await savedStep(page, "sheet");
  expect(settings).toEqual({
    ...chosen,
    headingRow: 1,
    action: "delete",
    deleteConditions: [
      expect.objectContaining({ column: "Status", compareTo: "Paid" }),
    ],
    ifSeveralToDelete: "stop",
  });
});

test("a renamed column is missing, keeps its value, and changes no other step", async ({
  signedIn,
}) => {
  const page = await signedIn("renamed");
  const conditions = [
    { column: "phone no.", operator: "equals", compareTo: "98" },
  ];
  const steps = [
    aStep("update", "google-sheets", {
      action: "update",
      ...chosen,
      updateConditions: conditions,
      values: { Status: "Called" },
    }),
    {
      ...aStep("find", "google-sheets", {
        action: "find",
        ...chosen,
        findConditions: conditions,
      }),
      name: "FIND_ROWS",
    },
    aStep("text", "format-text", { text: "Call @<find.row.Phone no.>@" }),
  ];
  const google = await setUp(page, ...steps);
  const leads = google.files[LEADS]?.tabs[0];
  if (!leads) throw new Error("No tab");
  leads.names = ["Name", "Mobile", "State"];
  leads.title = "Leads";

  // Nobody clicks anything to see it.
  const panel = await openPanel(page, "GOOGLE_SHEETS_1");
  const column = panel.getByRole("combobox", { name: "Column", exact: true });
  const toWrite = panel.getByRole("combobox", { name: "Column to update 1" });
  await expect(column).toHaveText("phone no. (not found)");
  await expect(column).toHaveAttribute("aria-invalid", "true");
  await expect(toWrite).toHaveText("Status (not found)");
  await expect(panel.getByRole("combobox", { name: "Tab" })).toHaveText(
    "Leads",
  );
  // The panel saw that by itself, so closing asks nothing and saves nothing.
  await panel.getByRole("button", { name: "Close", exact: true }).click();
  await expect(panel).toBeHidden();
  for (const step of steps) {
    expect(await savedStep(page, step.id)).toEqual(step);
  }

  await openPanel(page, "GOOGLE_SHEETS_1");
  await expect(column).toHaveText("phone no. (not found)");
  await panel.getByRole("button", { name: "Save", exact: true }).click();
  await expect(
    panel.getByText("Column “phone no.” not found in row 1").first(),
  ).toBeVisible();
  await choose(panel, "Column", "Mobile");
  await choose(panel, "Column to update 1", "State");
  // A column that was added, but has no value, never goes away without a word.
  await panel.getByRole("button", { name: "Add column" }).click();
  await choose(panel, "Column to update 2", "Name");
  await panel.getByRole("button", { name: "Save", exact: true }).click();
  await expect(page.locator('[data-slot="problem-box"]')).toHaveText(
    "Enter a value for “Name”, or remove it.",
  );
  await panel.getByRole("button", { name: "Remove Name" }).click();
  await save(panel);
  expect((await savedStep(page, "update")).settings).toMatchObject({
    seen: { tab: "Leads", columns: ["Name", "Mobile", "State"] },
    updateConditions: [{ column: "Mobile", compareTo: "98" }],
    values: { State: "Called" },
  });
  for (const step of steps.slice(1)) {
    expect(await savedStep(page, step.id)).toEqual(step);
  }
  expect(google.asked.logins).toEqual([]);
});

test("a look at the tab takes no message away that is still true", async ({
  signedIn,
}) => {
  const page = await signedIn("unchanged");
  const google = await playGoogle(page);
  await openPage(page, {
    steps: [
      aStep("add", "google-sheets", {
        ...chosen,
        values: { Status: "@<gone.text>@" },
      }),
    ],
    problems: [
      {
        stepId: "add",
        setting: "values.Status",
        kind: "reference",
        message: "The step it reads from is gone",
      },
    ],
  });
  const panel = await openAndRead(page, "GOOGLE_SHEETS_1");
  const again = panel.getByRole("button", { name: "Reload columns" });
  const message = panel.getByText("reads from is gone").first();
  await expect(again).toBeEnabled();
  await expect(message).toBeVisible();

  const leads = google.files[LEADS];
  if (!leads?.tabs[0]) throw new Error("No tab");
  leads.name = "Leads 2027";
  await again.click();
  await expect(spreadsheet(panel)).toHaveText("Leads 2027");
  await expect(message).toBeVisible();
  // Other columns mend no reference either.
  leads.tabs[0].names = ["Name", "Phone no.", "Status", "City"];
  await again.click();
  await expect(panel.getByText("1 of 4")).toBeVisible();
  await expect(message).toBeVisible();
});

test("a column that is gone is reported, and so is a tab", async ({
  signedIn,
}) => {
  const page = await signedIn("gone");
  const google = await setUp(
    page,
    aStep("update", "google-sheets", {
      action: "update",
      ...chosen,
      updateConditions: [
        { column: "phone no.", operator: "equals", compareTo: "98" },
      ],
      values: { Status: "Called" },
    }),
  );
  const leads = google.files[LEADS]?.tabs[0];
  if (!leads) throw new Error("No tab");
  leads.names = ["Name", "State"];

  const panel = await openPanel(page, "GOOGLE_SHEETS_1");
  const column = panel.getByRole("combobox", { name: "Column", exact: true });
  const toWrite = panel.getByRole("combobox", { name: "Column to update 1" });
  await expect(column).toHaveText("phone no. (not found)");
  await expect(column).toHaveAttribute("aria-invalid", "true");
  await expect(toWrite).toHaveText("Status (not found)");
  await panel.getByRole("button", { name: "Save" }).click();
  await expect(
    panel.getByText("Column “phone no.” not found in row 1").first(),
  ).toBeVisible();

  leads.names = ["Name", "State", "Mobile"];
  await reload(panel);
  await choose(panel, "Column", "Mobile");
  await choose(panel, "Column to update 1", "State");
  await save(panel);
  expect((await savedStep(page, "update")).settings).toMatchObject({
    updateConditions: [{ column: "Mobile", compareTo: "98" }],
    values: { State: "Called" },
  });

  google.files[LEADS]?.tabs.shift();
  await openPanel(page, "GOOGLE_SHEETS_1");
  await expect(
    panel.getByText(
      "The tab “Asha's leads” no longer exists. Choose another one.",
    ),
  ).toBeVisible();
  // A name that is there twice, and one that is empty, as the steps know them.
  await choose(panel, "Tab", "Old");
  await expectRead(panel);
  await column.click();
  await expect(page.getByRole("option")).toHaveText([
    "Mobile (not found)",
    "Name",
    "Column B",
    "Name (2)",
  ]);
});

test("only the step's own account can choose, and each way of failing says why", async ({
  signedIn,
}) => {
  const page = await signedIn("wrong");
  const google = await playGoogle(page, {
    choice: googleChoice("asha@example.com", "ben@example.com"),
  });
  await openPage(page, {
    steps: [
      {
        ...aStep("read", "google-sheets", {
          ...chosen,
          action: "find",
        }),
        connectionId: "asha",
      },
    ],
  });
  const panel = await openAndRead(page, "GOOGLE_SHEETS_1");
  const alert = panel.getByRole("alert");

  google.person = "carla@example.com";
  await spreadsheet(panel).click();
  await expect(alert).toContainText(
    "You chose carla@example.com at Google, but this step uses asha@example.com.",
  );
  expect(google.asked.pickers).toEqual([]);

  // Somebody who closes the window knows why nothing happened.
  google.person = null;
  await spreadsheet(panel).click();
  await expect(alert).toBeHidden();
  await expect(spreadsheet(panel)).toBeEnabled();
  expect(google.asked.logins.map(({ prompt }) => prompt)).toEqual([
    "",
    // So that Google does not take the wrong one again.
    "select_account",
  ]);

  google.person = "asha@example.com";
  await spreadsheet(panel).click();
  await inPicker(page).getByRole("button", { name: "Cancel" }).click();
  await expect(spreadsheet(panel)).toBeEnabled();
  await expect(spreadsheet(panel)).toHaveText("Leads 2026");
  // Reading the same again is no change, so nothing asks about saving it.
  await reload(panel);
  await expect.poll(() => google.asked.tables.length).toBe(2);
  await expectRead(panel);
  await panel.getByRole("button", { name: "Close", exact: true }).click();
  await expect(panel).toBeHidden();

  await openAndRead(page, "GOOGLE_SHEETS_1");
  // Google opens for an account only what was chosen with it.
  const { [LEADS]: leads, ...others } = google.files;
  google.files = others;
  google.person = "ben@example.com";
  await choose(panel, "Account", "ben@example.com");
  await expect(
    panel.getByText("Another account chose this spreadsheet."),
  ).toContainText("ben@example.com");
  await expect(alert).toContainText(
    "This account cannot open the spreadsheet.",
  );
  if (leads) google.files = { ...others, [LEADS]: leads };
  await pickFile(page, panel, "Leads 2026");
  await expect(
    panel.getByText("Another account chose this spreadsheet."),
  ).toBeHidden();
  await save(panel);
  expect(await savedStep(page, "read")).toMatchObject({
    connectionId: "ben",
    settings: { sheetId: "0", seen: { connectionId: "ben" } },
  });
});

test("a spreadsheet of another step is taken without Google's window", async ({
  signedIn,
}) => {
  const page = await signedIn("reuses");
  const google = await setUp(
    page,
    { ...aStep("watch", "google-sheets-trigger", chosen), name: "NEW_LEAD" },
    { ...finding, name: "FIND_LEAD" },
    { ...aStep("add", "google-sheets"), name: "ADD_BILL" },
  );
  let panel = await openPanel(page, "ADD_BILL");
  await spreadsheet(panel).click();
  const list = fileList(page);
  const files = list.getByRole("menuitemradio");
  await expect(files).toHaveText(["Leads 2026Used in NEW_LEAD, FIND_LEAD"]);
  // Escape closes the list alone.
  await page.keyboard.press("Escape");
  await expect(list).toBeHidden();
  await expect(panel).toBeVisible();

  await spreadsheet(panel).click();
  await files.click();
  await expect(spreadsheet(panel)).toHaveText("Leads 2026");
  await choose(panel, "Tab", "Asha's leads");
  await expect(panel.getByText("0 of 3")).toBeVisible();
  expect(google.asked).toMatchObject({ logins: [], pickers: [] });

  // There is no other to list, so Google's window opens at once. What is chosen
  // there is in the list before it is saved.
  await spreadsheet(panel).click();
  await inPicker(page).getByRole("button", { name: "Bills" }).click();
  await expect(spreadsheet(panel)).toHaveText("Bills");
  expect(google.asked.pickers).toHaveLength(1);
  await choose(panel, "Tab", "All");
  await spreadsheet(panel).click();
  await expect(files).toHaveText([
    "BillsChosen here, not saved yet",
    "Leads 2026Used in NEW_LEAD, FIND_LEAD",
  ]);
  await expect(files.first()).toBeChecked();
  await expect(files.last()).not.toBeChecked();
  await page.keyboard.press("Escape");
  // Now Google asks for no login, so its window opens while the list still closes.
  await openGoogle(page, panel);
  await expect(page.locator("body")).toHaveCSS("pointer-events", "auto");
  await expect(list).toHaveCount(0);
  await expect(page.locator("body")).toHaveCSS("pointer-events", "auto");
  await inPicker(page).getByRole("button", { name: "Cancel" }).click();
  await expect(spreadsheet(panel)).toBeEnabled();
  expect(google.asked.logins).toHaveLength(1);
  await textbox(panel, "Amount").fill("7000");
  await save(panel);
  expect((await savedStep(page, "add")).settings).toMatchObject({
    spreadsheetId: BILLS,
    seen: { spreadsheet: "Bills", connectionId: "asha" },
  });

  // The trigger lists those of the steps after it, also one that is gone by now.
  const { [BILLS]: _, ...left } = google.files;
  google.files = left;
  panel = await openAndRead(page, "NEW_LEAD");
  await spreadsheet(panel).click();
  await expect(files).toHaveText([
    "Leads 2026Used in NEW_LEAD, FIND_LEAD",
    "BillsUsed in ADD_BILL",
  ]);
  await files.last().click();
  await expect(
    panel.getByText("This account cannot open the spreadsheet."),
  ).toBeAttached();
});

test("a spreadsheet that another account chose is named, and cannot be taken", async ({
  signedIn,
}) => {
  const page = await signedIn("reuses-not");
  const google = await playGoogle(page, {
    choice: googleChoice("asha@example.com", "ben@example.com"),
  });
  await openPage(page, {
    steps: [
      { ...finding, name: "FIND_LEAD", connectionId: "asha" },
      { ...aStep("add", "google-sheets"), connectionId: "ben" },
    ],
  });
  const panel = await openPanel(page, "GOOGLE_SHEETS_1");
  await spreadsheet(panel).click();
  const list = fileList(page);
  await expect(list).toContainText(
    "“Leads 2026” was chosen with asha@example.com. To use it here, switch to that account at the top.",
  );
  await expect(list.getByRole("menuitemradio")).toHaveCount(0);
  await page.keyboard.press("Escape");

  await choose(panel, "Account", "asha@example.com");
  await spreadsheet(panel).click();
  await expect(list).not.toContainText("was chosen with");
  await list.getByRole("menuitemradio", { name: "Leads 2026" }).click();
  await choose(panel, "Tab", "Asha's leads");
  await textbox(panel, "Status").fill("New");
  await save(panel);
  expect(await savedStep(page, "add")).toMatchObject({
    connectionId: "asha",
    settings: { seen: { connectionId: "asha" } },
  });
  expect(google.asked).toMatchObject({ logins: [], pickers: [] });
});

test("what went wrong in Google's window is said, also when the tab cannot be read", async ({
  signedIn,
}) => {
  const page = await signedIn("mistaken");
  const google = await setUp(page, finding);
  google.files = {};
  google.person = "carla@example.com";
  const panel = await openPanel(page, "GOOGLE_SHEETS_1");
  const alert = panel.getByRole("alert");
  await expect(alert).toContainText(
    "This account cannot open the spreadsheet.",
  );

  await spreadsheet(panel).click();
  await expect(alert).toContainText("You chose carla@example.com at Google");
  // It did look at the tab again.
  expect(google.asked.tables).toHaveLength(2);
});

test("going back while Google's window is open leaves a page that works", async ({
  signedIn,
  database,
}) => {
  const page = await signedIn("back");
  await playGoogle(page);
  await addWorkflow(
    database,
    "back",
    draftOf([["read", "google-sheets", "GOOGLE_SHEETS_1"]]),
  );
  await page.goto("/workflows");
  await page.getByRole("link", { name: /^Unpaid bills/ }).click();
  await page.locator('[data-slot="base-node"]').dblclick();
  const panel = page.getByRole("dialog", { name: "GOOGLE_SHEETS_1" });
  await spreadsheet(panel).click();
  await expect(inPicker(page).getByLabel("Search")).toBeVisible();

  await page.goBack();
  await expect(page.getByRole("link", { name: /^Unpaid bills/ })).toBeVisible();
  await expect(page.locator(".picker-dialog")).toHaveCount(0);
  await page.getByRole("link", { name: /^Unpaid bills/ }).click();
  await expect(page.locator('[data-slot="base-node"]')).toBeVisible();
});

test("a tab that could not be read takes no values, and nobody's account", async ({
  signedIn,
}) => {
  const page = await signedIn("unread");
  const google = await playGoogle(page, {
    choice: googleChoice("asha@example.com", "ben@example.com"),
  });
  const step = aStep("add", "google-sheets", {
    ...chosen,
    values: { Status: "New" },
  });
  await openPage(page, { steps: [{ ...step, connectionId: "asha" }] });
  const panel = await openAndRead(page, "GOOGLE_SHEETS_1");

  google.files = {};
  google.person = "ben@example.com";
  await choose(panel, "Account", "ben@example.com");
  await choose(panel, "Tab", "Old");
  await expect(panel.getByRole("alert")).toContainText(
    "This account cannot open the spreadsheet.",
  );
  await expect(
    panel.getByText("Another account chose this spreadsheet."),
  ).toBeVisible();
  await expect(
    panel.getByText("The columns of this tab were not read."),
  ).toBeVisible();
  await panel.getByRole("button", { name: "Save" }).click();
  await expect(
    panel.getByText("The columns of the tab “Old” were not read."),
  ).toBeVisible();
});

/** Keeps the next such request waiting until the test lets it go on. */
async function holdNext(
  page: Page,
  address: string,
  times = 1,
): Promise<() => void> {
  let letGo = () => {};
  const held = new Promise<void>((resolve) => {
    letGo = resolve;
  });
  await page.route(
    address,
    async (route) => {
      await held;
      await route.fallback();
    },
    { times },
  );
  return letGo;
}
const holdNextRead = (page: Page) => holdNext(page, "**/api/tables");

test("the settings stay when the connection drops while columns are read", async ({
  signedIn,
}) => {
  const page = await signedIn("offline");
  // It was never saved, so it uses the only account without naming it.
  await setUp(page, finding);
  const panel = await openAndRead(page, "GOOGLE_SHEETS_1");
  await page.route("**/api/tables", (route) => route.abort());
  await page.route("**/api/connections*", (route) => route.abort());
  const secondFailure = page.waitForEvent("requestfailed", (request) =>
    request.url().includes("/api/connections"),
  );
  await reload(panel);
  await secondFailure;
  await expect(panel.getByRole("alert")).toContainText(
    "Check your connection and try again.",
  );
  await expect(panel.getByRole("button", { name: "Save" })).toBeVisible();

  await page.unroute("**/api/connections*");
  await page.unroute("**/api/tables");
  // The first one played Google's answer.
  await page.route("**/api/tables", (route) =>
    route.fulfill({
      json: {
        name: "Leads 2026",
        tabs: [{ id: "0", name: "Asha's leads" }],
        tab: { id: "0", name: "Asha's leads", columns: ["Name", "City"] },
      },
    }),
  );
  await reload(panel);
  await expect(panel.getByRole("alert")).toBeHidden();
  await panel.getByRole("button", { name: "Add condition" }).click();
  await panel.getByRole("combobox", { name: "Column", exact: true }).click();
  await expect(page.getByRole("option")).toHaveText(["Name", "City"]);
});

test("closing Google's window reads the columns that it cut off", async ({
  signedIn,
}) => {
  const page = await signedIn("cut-off");
  await setUp(page, finding);
  const panel = await openAndRead(page, "GOOGLE_SHEETS_1");

  const letGo = await holdNextRead(page);
  await choose(panel, "Tab", "Old");
  await expect(panel.getByText("Loading columns…")).toBeVisible();
  await spreadsheet(panel).click();
  await inPicker(page).getByRole("button", { name: "Cancel" }).click();
  await expectRead(panel);
  letGo();
  await save(panel);
  expect(await savedStep(page, "read")).toMatchObject({
    settings: {
      sheetId: "7",
      seen: { tab: "Old", columns: ["Name", "Column B", "Name (2)"] },
    },
  });
});

test("saving waits for the columns of a tab that was just chosen", async ({
  signedIn,
}) => {
  const page = await signedIn("at-once");
  await setUp(page, finding, {
    ...aStep("add", "google-sheets", { ...chosen, values: { Status: "New" } }),
    name: "ADD_ROW",
  });
  const old = { tab: "Old", columns: ["Name", "Column B", "Name (2)"] };
  const saveAtOnce = async (name: string) => {
    const panel = await openAndRead(page, name);
    const letGo = await holdNextRead(page);
    await choose(panel, "Tab", "Old");
    await panel.getByRole("button", { name: "Save", exact: true }).click();
    await expect(panel.getByText("Loading columns…")).toBeVisible();
    letGo();
    return panel;
  };

  const read = await saveAtOnce("GOOGLE_SHEETS_1");
  await expect(read).toBeHidden();
  expect((await savedStep(page, "read")).settings).toMatchObject({ seen: old });

  // A step that cannot be saved has the columns too, so it can be put right.
  const add = await saveAtOnce("ADD_ROW");
  await expect(add.getByText("0 of 3")).toBeVisible();
  await expect(add.getByText("Status missing")).toBeVisible();
});

test("saving waits for the look at the tab that opening the panel began", async ({
  signedIn,
}) => {
  const page = await signedIn("early");
  const step = {
    ...aStep("add", "google-sheets", {
      ...chosen,
      values: { Status: "New" },
    }),
    connectionId: "asha",
  };
  const google = await setUp(page, step);
  const leads = google.files[LEADS]?.tabs[0];
  if (!leads) throw new Error("No tab");
  leads.names = ["Name", "Phone no.", "State"];
  let checks = 0;
  page.on("request", (request) => {
    if (request.url().includes("/api/settings-check")) checks++;
  });
  const missing = page
    .getByRole("alert")
    .filter({ hasText: "Column “Status” not found in row 1" });

  const letGo = await holdNextRead(page);
  const asked = page.waitForRequest("**/api/tables");
  const panel = await openPanel(page, "GOOGLE_SHEETS_1");
  const saveButton = panel.getByRole("button", { name: "Save", exact: true });
  await asked;
  // The columns that were saved are there, but they are old.
  await expect(panel.getByText("1 of 3")).toBeVisible();
  await saveButton.click();
  await expect(saveButton).toBeDisabled();
  expect(checks).toBe(0);
  letGo();
  await expect(missing).toBeVisible();
  await panel.getByRole("button", { name: "Close", exact: true }).click();
  await expect(panel).toBeHidden();

  // The look may also begin only while the step is being checked.
  // React's strict mode asks twice for the accounts.
  const giveAccounts = await holdNext(page, "**/api/connections*", 2);
  const giveCheck = await holdNext(page, "**/api/settings-check");
  const giveColumns = await holdNextRead(page);
  await openPanel(page, "GOOGLE_SHEETS_1");
  const checking = page.waitForRequest("**/api/settings-check");
  await saveButton.click();
  await checking;
  const reading = page.waitForRequest("**/api/tables");
  giveAccounts();
  await reading;
  const checked = page.waitForResponse("**/api/settings-check");
  giveCheck();
  await checked;
  giveColumns();
  await expect(missing).toBeVisible();
  expect(await savedStep(page, "add")).toEqual(step);
});

test("without the key for Google's window, the panel says that it is missing", async ({
  signedIn,
}) => {
  const page = await signedIn("unset");
  const choice = googleChoice("asha@example.com");
  choice.login.browser = null;
  await playGoogle(page, { choice });
  await openPage(page, { steps: [aStep("read", "google-sheets")] });
  const panel = await openPanel(page, "GOOGLE_SHEETS_1");
  await spreadsheet(panel).click();
  await expect(panel.getByRole("alert")).toHaveText(
    "Choosing a spreadsheet is not set up on this platform yet.",
  );
});

test("the trigger says what it starts with, and why it is silent", async ({
  signedIn,
  database,
}) => {
  const page = await signedIn("watcher");
  await playGoogle(page);
  const step = aStep("watch", "google-sheets-trigger", {
    ...chosen,
    on: "changed",
    columns: ["Status"],
  });
  const { workspaceId } = await addPublished(database, "watcher", []);
  const { id } = await database.connection.create({
    data: {
      workspaceId,
      app: "google",
      name: "asha@example.com",
      encryptedData: Buffer.from("x"),
      lockedKey: Buffer.from("x"),
      masterKeyVersion: "x",
    },
  });
  step.connectionId = id;
  const { workflowId } = await addPublished(database, "watcher", [step]);
  await database.check.updateMany({
    where: { workspaceId },
    data: {
      error: { message: "The tab “Leads” has 300,000 cells." },
    },
  });

  const shown = { ...step, connectionId: "asha" };
  await openPage(page, { steps: [shown], workflowId });
  const panel = await openPanel(page, "GOOGLE_SHEETS_TRIGGER_1");
  await expect(
    panel.getByText("Rows that are there now do not start the workflow."),
  ).toBeVisible();
  await expect(panel.getByRole("alert")).toContainText(
    "The tab “Leads” has 300,000 cells.",
  );
  await expect(panel.getByRole("combobox", { name: "Column 1" })).toHaveText(
    "Status",
  );
  await panel.getByRole("button", { name: "Add column" }).click();
  await choose(panel, "Column 2", "Name");
  await save(panel);
  expect((await savedStep(page, "watch")).settings).toMatchObject({
    columns: ["Status", "Name"],
  });
});
