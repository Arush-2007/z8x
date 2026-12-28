import type { Locator, Page } from "@playwright/test";
import {
  BILLS,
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
  openPage,
  openPanel,
  pickerOf,
  save,
  savedStep,
} from "./panels";
import { addWorkflow, draftOf, expect, test } from "./setup";

const hook = aStep("hook", "webhook-trigger");
/** In another order than the panel's, as Postgres gives it back. */
const seen = {
  tab: "Asha's leads",
  spreadsheet: "Leads 2026",
  columns: ["Name", "Phone no.", "Status"],
  connectionId: "asha",
};
const chosen = { spreadsheetId: LEADS, sheetId: "0", seen };

const inPicker = (page: Page) =>
  page.frameLocator('iframe[title="Google Picker"]');
const spreadsheet = (panel: Locator) =>
  panel.getByRole("button", { name: /^Spreadsheet: / });
const hasSpreadsheet = (panel: Locator, name: string) =>
  expect(spreadsheet(panel)).toHaveAccessibleName(`Spreadsheet: ${name}`);

async function pickFile(page: Page, panel: Locator, name: string) {
  await spreadsheet(panel).click();
  await inPicker(page).getByRole("button", { name }).click();
  await hasSpreadsheet(panel, name);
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
    aStep("find", "google-sheets-find", chosen),
    aStep("add", "google-sheets-add"),
  );
  const panel = await openPanel(page, "GOOGLE_SHEETS_ADD_1");
  // What goes into the columns is asked once a tab is chosen.
  await expect(panel.getByText("Match the columns")).toBeHidden();
  await expect(panel.getByRole("combobox", { name: "Tab" })).toBeDisabled();
  await panel.getByRole("button", { name: "Save" }).click();
  const list = panel.getByRole("alert");
  await expect(list).toContainText("Fix 3 problems before saving");
  await expect(panel.getByText("Choose a spreadsheet")).toHaveCount(2);
  await expect(panel.getByText("Choose a tab")).toHaveCount(2);

  // Google's window belongs to another website, and keeps what is typed there.
  await spreadsheet(panel).click();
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
  await hasSpreadsheet(panel, "Leads 2026");
  await expect(page.locator(".picker-dialog")).toHaveCount(0);
  await expect(panel.getByText("Choose a spreadsheet")).toBeHidden();

  // The tab with a chart has no rows.
  await panel.getByRole("combobox", { name: "Tab" }).click();
  await expect(page.getByRole("option")).toHaveText(["Asha's leads", "Old"]);
  await page.getByRole("option", { name: "Asha's leads" }).click();
  await expect(panel.getByText("3 columns")).toBeVisible();
  await expect(panel.getByText("0 of 3 mapped")).toBeVisible();

  await panel.getByRole("button", { name: /configure columns/ }).click();
  const match = page.getByRole("dialog", { name: "Match the columns" });
  await match.getByLabel("Status").fill("New");
  await match.getByRole("button", { name: "Auto-map by name" }).click();
  // The columns of an earlier step are known before anything has run.
  await expect(match.getByLabel("Name", { exact: true })).toHaveValue(
    "@<GOOGLE_SHEETS_FIND_1.row.Name>@",
  );
  await expect(match.getByLabel("Status")).toHaveValue("New");
  await match.getByLabel("Phone no.").fill("");
  await match.getByLabel("Phone no.").pressSequentially("@<google_sheets_f");
  await expect(
    pickerOf(page).getByText("@<GOOGLE_SHEETS_FIND_1.row.Phone no.>@"),
  ).toBeVisible();
  await match.getByLabel("Phone no.").fill("");
  await match.getByRole("button", { name: "Done" }).click();
  await expect(panel.getByText("2 of 3 mapped")).toBeVisible();

  // Cancel brings back what was there, and the buttons do what typing does.
  await panel.getByRole("button", { name: /configure columns/ }).click();
  const clear = match.getByRole("button", { name: "Clear" });
  await expect(clear).toHaveCount(2);
  await clear.first().click();
  await expect(match.getByLabel("Name", { exact: true })).toHaveValue("");
  await expect(clear).toHaveCount(1);
  await match.getByRole("button", { name: "Insert a field" }).nth(1).click();
  await expect(match.getByLabel("Phone no.")).toBeFocused();
  await expect(pickerOf(page)).toHaveCount(1);
  await pickerOf(page)
    .getByRole("button", { name: /^GOOGLE_SHEETS_FIND_1/ })
    .click();
  await pickerOf(page)
    .getByRole("button", { name: /Status/ })
    .click();
  await expect(match.getByLabel("Phone no.")).toHaveValue(
    "@<GOOGLE_SHEETS_FIND_1.row.Status>@",
  );
  await match.getByLabel("Status").fill("");
  await expect(match.getByText("1 of 3 mapped")).toBeVisible();
  await match.getByRole("button", { name: "Cancel" }).click();
  await expect(match).toBeHidden();
  await expect(panel.getByText("2 of 3 mapped")).toBeVisible();
  await save(panel);

  expect((await savedStep(page, "add")).settings).toEqual({
    spreadsheetId: LEADS,
    sheetId: "0",
    seen,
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
  await openPanel(page, "GOOGLE_SHEETS_ADD_1");
  await expect(panel.getByRole("combobox", { name: "Tab" })).toHaveText(
    "Asha's leads",
  );
  await expect(panel.getByText("2 of 3 mapped")).toBeVisible();
  await expect
    .poll(() => google.asked.tables)
    .toEqual([
      {
        type: "google-sheets-add",
        version: 1,
        connectionId: "asha",
        file: LEADS,
        tab: "0",
      },
    ]);
  expect(google.asked.logins).toHaveLength(1);

  // Another spreadsheet has other columns. What was filled in stays in sight.
  await pickFile(page, panel, "Bills");
  await expect(panel.getByRole("combobox", { name: "Tab" })).toHaveText("All");
  await expect(
    panel.getByText("“Status”, “Name” are missing from this tab."),
  ).toBeVisible();
  await panel.getByRole("button", { name: "Save" }).click();
  await expect(
    panel.getByText("The tab has no column “Status”."),
  ).toBeVisible();
  await panel.getByRole("button", { name: /configure columns/ }).click();
  await match.getByRole("button", { name: "Remove mapping of Name" }).click();
  await choose(match, "New column for Status", "Amount");
  await match.getByRole("button", { name: "Done" }).click();
  await save(panel);
  expect((await savedStep(page, "add")).settings).toMatchObject({
    spreadsheetId: BILLS,
    sheetId: "0",
    values: { Amount: "New" },
  });
});

test("a column that was renamed in the sheet keeps its value, in every step", async ({
  signedIn,
}) => {
  const page = await signedIn("renamed");
  const conditions = [
    { column: "phone no.", operator: "equals", compareTo: "98" },
  ];
  const google = await setUp(
    page,
    aStep("update", "google-sheets-update", {
      ...chosen,
      conditions,
      values: { Status: "Called" },
    }),
    aStep("find", "google-sheets-find", { ...chosen, conditions }),
    aStep("text", "format-text", { text: "Call @<find.row.Phone no.>@" }),
  );
  const leads = google.files[LEADS]?.tabs[0];
  if (!leads) throw new Error("No tab");
  leads.names = ["Name", "Mobile", "State"];
  leads.title = "Leads";

  // Nobody clicks anything to see it.
  const panel = await openPanel(page, "GOOGLE_SHEETS_UPDATE_1");
  const column = panel.getByRole("combobox", { name: "Column" });
  const phone = panel.getByRole("group", { name: "The column “Phone no.”" });
  const status = panel.getByRole("group", { name: "The column “Status”" });
  await expect(phone).toContainText(
    "“Phone no.” is now “Mobile”. Is it the same column?",
  );
  await expect(column).toHaveText("phone no. (not found)");
  // Nothing was changed, so leaving asks nothing, and the question comes back.
  await panel.getByRole("button", { name: "Close", exact: true }).click();
  await expect(panel).toBeHidden();
  await openPanel(page, "GOOGLE_SHEETS_UPDATE_1");
  const yes = { name: "Yes, it was renamed" };
  await phone.getByRole("button", yes).click();
  await panel.getByRole("button", { name: "Save", exact: true }).click();
  await expect(
    panel.getByText("Say whether “State” is still the column “Status”"),
  ).toBeVisible();
  await status.getByRole("button", yes).click();
  await expect(panel.getByText(/^Say whether/)).toBeHidden();
  await expect(panel.getByRole("status")).toHaveText([
    /^The column “Phone no.” is now “Mobile”\./,
    /^The column “Status” is now “State”\./,
  ]);
  await expect(panel.getByRole("combobox", { name: "Tab" })).toHaveText(
    "Leads",
  );
  await expect(column).toHaveText("Mobile");
  await panel.getByRole("button", { name: "Close", exact: true }).click();
  await expect(
    page.getByRole("alertdialog", { name: "Close without saving?" }),
  ).toBeVisible();
  await page.getByRole("button", { name: "Keep editing" }).click();
  await save(panel);
  const columns = ["Name", "Mobile", "State"];
  const settings = {
    seen: { tab: "Leads", columns },
    conditions: [{ column: "Mobile", compareTo: "98" }],
  };
  expect((await savedStep(page, "update")).settings).toMatchObject({
    ...settings,
    values: { State: "Called" },
  });
  expect((await savedStep(page, "find")).settings).toMatchObject(settings);
  expect((await savedStep(page, "text")).settings).toMatchObject({
    text: "Call @<find.row.Mobile>@",
  });
  expect(google.asked.logins).toEqual([]);

  // A column that was only added is kept without a question.
  leads.names.push("City");
  const other = await openPanel(page, "GOOGLE_SHEETS_FIND_1");
  await expect(other.getByText("4 columns")).toBeVisible();
  await expect(other.getByRole("status")).toBeHidden();
  await other.getByRole("button", { name: "Close", exact: true }).click();
  await expect(other).toBeHidden();
  for (const id of ["find", "update"]) {
    expect((await savedStep(page, id)).settings).toMatchObject({
      seen: { columns: [...columns, "City"] },
    });
  }
});

test("reading the tab takes away only the messages that it mends", async ({
  signedIn,
}) => {
  const page = await signedIn("mended");
  const google = await playGoogle(page);
  const gone = "The step it reads from is gone.";
  await openPage(page, {
    steps: [
      aStep("update", "google-sheets-update", {
        ...chosen,
        conditions: [
          { column: "Name", operator: "equals", compareTo: "@<gone.text>@" },
        ],
        values: { Status: "@<gone.text>@", City: "Pune" },
      }),
    ],
    problems: ["conditions.0.compareTo", "values.Status"].map((setting) => ({
      stepId: "update",
      setting,
      kind: "reference",
      message: gone,
    })),
  });
  const read = page.waitForResponse("**/api/tables");
  const panel = await openPanel(page, "GOOGLE_SHEETS_UPDATE_1");
  const under = (message: string) =>
    panel.locator("[data-slot=form-message]").filter({ hasText: message });
  await read;
  const reload = panel.getByRole("button", { name: "Reload columns" });
  await expect(reload).toBeEnabled();
  await expect(under(gone)).toHaveCount(2);

  // What saving says stays as well, but for the column that is there now.
  const value = panel.getByRole("textbox", { name: "Value" });
  await value.fill("98");
  await expect(under(gone)).toHaveCount(1);
  await choose(panel, "Column", "Status");
  await value.fill("");
  await panel.getByRole("button", { name: "Save", exact: true }).click();
  const city = under("The tab has no column “City”.");
  await expect(city).toBeVisible();
  google.files[LEADS]?.tabs[0]?.names.push("City");
  await reload.click();
  await expect(panel.getByText("4 columns")).toBeVisible();
  await expect(city).toBeHidden();
});

test("a column that took the place of another gets none of its values", async ({
  signedIn,
}) => {
  const page = await signedIn("replaced");
  const google = await setUp(
    page,
    aStep("add", "google-sheets-add", { ...chosen, values: { Status: "New" } }),
    aStep("find", "google-sheets-find", {
      ...chosen,
      conditions: [{ column: "Status", operator: "equals", compareTo: "New" }],
    }),
  );
  const leads = google.files[LEADS]?.tabs[0];
  if (!leads) throw new Error("No tab");
  leads.names = ["Name", "Phone no.", "Email"];

  const panel = await openPanel(page, "GOOGLE_SHEETS_ADD_1");
  const question = panel.getByRole("group", { name: "The column “Status”" });
  const missing = panel.getByText("“Status” is missing from this tab.");
  await question.getByRole("button", { name: "Yes, it was renamed" }).click();
  await expect(missing).toBeHidden();
  // A click that was wrong can be taken back.
  await panel.getByRole("button", { name: "Undo" }).click();
  await expect(missing).toBeVisible();
  await question
    .getByRole("button", { name: "No, it is another column" })
    .click();
  await expect(panel.getByRole("status")).toContainText(
    "“Email” is another column than “Status”.",
  );
  await expect(missing).toBeVisible();

  // Then the same column gets yet another name, which is a new question.
  leads.names = ["Name", "Phone no.", "State"];
  await panel.getByRole("button", { name: "Reload columns" }).click();
  await question.getByRole("button", { name: "Yes, it was renamed" }).click();
  leads.names = ["Name", "Phone no.", "Stage"];
  await panel.getByRole("button", { name: "Reload columns" }).click();
  await expect(question).toContainText("“Status” is now “Stage”.");
  await expect(missing).toBeVisible();
  await question
    .getByRole("button", { name: "No, it is another column" })
    .click();

  await panel.getByRole("button", { name: /configure columns/ }).click();
  const write = page.getByRole("dialog", { name: "Match the columns" });
  await choose(write, "New column for Status", "Name");
  await write.getByRole("button", { name: "Done" }).click();
  await save(panel);
  expect((await savedStep(page, "add")).settings).toMatchObject({
    values: { Name: "New" },
  });
  // The other step keeps the old name, and says that it is missing.
  expect((await savedStep(page, "find")).settings).toMatchObject({
    conditions: [{ column: "Status" }],
    seen: { columns: ["Name", "Phone no.", "Stage"] },
  });
});

test("a column that is gone is reported, and so is a tab", async ({
  signedIn,
}) => {
  const page = await signedIn("gone");
  const google = await setUp(
    page,
    aStep("update", "google-sheets-update", {
      ...chosen,
      conditions: [
        { column: "phone no.", operator: "equals", compareTo: "98" },
      ],
      values: { Status: "Called" },
    }),
  );
  const leads = google.files[LEADS]?.tabs[0];
  if (!leads) throw new Error("No tab");
  // Nobody can tell which of the old ones this is.
  leads.names = ["Name", "State"];

  const panel = await openPanel(page, "GOOGLE_SHEETS_UPDATE_1");
  const column = panel.getByRole("combobox", { name: "Column" });
  await expect(column).toHaveText("phone no. (not found)");
  await expect(column).toHaveAttribute("aria-invalid", "true");
  await expect(
    panel.getByText("“phone no.” is missing from this tab."),
  ).toBeVisible();
  await expect(
    panel.getByText("“Status” is missing from this tab."),
  ).toBeVisible();
  await expect(panel.getByRole("status")).toBeHidden();
  await panel.getByRole("button", { name: "Save" }).click();
  await expect(
    panel.getByText("The tab has no column “phone no.”.").last(),
  ).toBeVisible();

  // The empty field shows how a value is written for what was chosen.
  const value = panel.getByRole("textbox", { name: "Value" });
  await choose(panel, "Operator", "Is before the date");
  await value.fill("");
  await expect(value).toHaveAttribute("placeholder", "DD/MM/YYYY");
  await choose(panel, "Operator", "Equals");
  await expect(value).toHaveAttribute("placeholder", "A value or a field");
  await value.fill("98");

  leads.names = ["Name", "State", "Mobile"];
  await panel.getByRole("button", { name: "Reload columns" }).click();
  await expect(panel.getByText("3 columns")).toBeVisible();
  // They stand where the old ones stood, and only a person knows better.
  const another = { name: "No, it is another column" };
  await panel.getByRole("button", another).first().click();
  await panel.getByRole("button", another).click();
  await choose(panel, "Column", "Mobile");
  await panel.getByRole("button", { name: /configure columns/ }).click();
  const write = page.getByRole("dialog", { name: "Columns to write" });
  await choose(write, "New column for Status", "State");
  await write.getByRole("button", { name: "Done" }).click();
  await save(panel);
  expect((await savedStep(page, "update")).settings).toMatchObject({
    conditions: [{ column: "Mobile", compareTo: "98" }],
    values: { State: "Called" },
  });

  google.files[LEADS]?.tabs.shift();
  await openPanel(page, "GOOGLE_SHEETS_UPDATE_1");
  await expect(
    panel.getByText("The tab “Asha's leads” no longer exists."),
  ).toBeVisible();
  // A name that is there twice, and one that is empty, as the steps know them.
  await choose(panel, "Tab", "Old");
  await expect(panel.getByText("3 columns")).toBeVisible();
  await panel.getByRole("combobox", { name: "Column" }).click();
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
      { ...aStep("read", "google-sheets-read", chosen), connectionId: "asha" },
    ],
  });
  const panel = await openPanel(page, "GOOGLE_SHEETS_READ_1");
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
  await hasSpreadsheet(panel, "Leads 2026");
  // Reading the same again is no change, so nothing asks about saving it.
  await panel.getByRole("button", { name: "Reload columns" }).click();
  await expect.poll(() => google.asked.tables.length).toBe(2);
  await expect(panel.getByText("3 columns")).toBeVisible();
  await panel.getByRole("button", { name: "Close", exact: true }).click();
  await expect(panel).toBeHidden();

  await openPanel(page, "GOOGLE_SHEETS_READ_1");
  await expect(panel.getByText("3 columns")).toBeVisible();
  // Google opens for an account only what was chosen with it.
  const { [LEADS]: leads, ...others } = google.files;
  google.files = others;
  google.person = "ben@example.com";
  await choose(panel, "Account", "ben@example.com");
  await expect(
    panel.getByText("Another account chose this spreadsheet."),
  ).toBeVisible();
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

test("going back while Google's window is open leaves a page that works", async ({
  signedIn,
  database,
}) => {
  const page = await signedIn("back");
  await playGoogle(page);
  await addWorkflow(
    database,
    "back",
    draftOf([["read", "google-sheets-read", "GOOGLE_SHEETS_READ_1"]]),
  );
  await page.goto("/workflows");
  await page.getByRole("link", { name: /^Unpaid bills/ }).click();
  await page.locator('[data-slot="base-node"]').dblclick();
  const panel = page.getByRole("dialog", { name: "GOOGLE_SHEETS_READ_1" });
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
  const step = aStep("add", "google-sheets-add", {
    ...chosen,
    values: { Status: "New" },
  });
  await openPage(page, { steps: [{ ...step, connectionId: "asha" }] });
  // Until then the panel shows what was saved, and does not know the other tabs.
  const read = page.waitForResponse("**/api/tables");
  const panel = await openPanel(page, "GOOGLE_SHEETS_ADD_1");
  await read;
  await expect(panel.getByText("3 columns")).toBeVisible();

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
  await expect(panel.getByText("The columns could not be read.")).toBeVisible();
  await panel.getByRole("button", { name: "Save" }).click();
  await expect(
    panel.getByText("The columns of the tab “Old” were not read."),
  ).toBeVisible();
});

/** Keeps the next look at a tab waiting until the test lets it go on. */
async function holdNextRead(page: Page): Promise<() => void> {
  let letGo = () => {};
  const held = new Promise<void>((resolve) => {
    letGo = resolve;
  });
  await page.route(
    "**/api/tables",
    async (route) => {
      await held;
      await route.fallback();
    },
    { times: 1 },
  );
  return letGo;
}

test("the settings stay when the connection drops while columns are read", async ({
  signedIn,
}) => {
  const page = await signedIn("offline");
  // It was never saved, so it uses the only account without naming it.
  await setUp(page, aStep("read", "google-sheets-read", chosen));
  const panel = await openPanel(page, "GOOGLE_SHEETS_READ_1");
  await expect(panel.getByText("3 columns")).toBeVisible();
  const reload = panel.getByRole("button", { name: "Reload columns" });

  await page.route("**/api/tables", (route) => route.abort());
  await page.route("**/api/connections*", (route) => route.abort());
  const secondFailure = page.waitForEvent("requestfailed", (request) =>
    request.url().includes("/api/connections"),
  );
  await reload.click();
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
  await reload.click();
  await expect(panel.getByText("2 columns")).toBeVisible();
  await expect(panel.getByRole("alert")).toBeHidden();
});

test("closing Google's window reads the columns that it cut off", async ({
  signedIn,
}) => {
  const page = await signedIn("cut-off");
  await setUp(page, aStep("read", "google-sheets-read", chosen));
  const panel = await openPanel(page, "GOOGLE_SHEETS_READ_1");
  await expect(panel.getByText("3 columns")).toBeVisible();

  const letGo = await holdNextRead(page);
  await choose(panel, "Tab", "Old");
  await expect(panel.getByText("Loading columns…")).toBeVisible();
  await spreadsheet(panel).click();
  await inPicker(page).getByRole("button", { name: "Cancel" }).click();
  await expect(panel.getByText("3 columns")).toBeVisible();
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
  await setUp(
    page,
    aStep("read", "google-sheets-read", chosen),
    aStep("add", "google-sheets-add", { ...chosen, values: { Status: "New" } }),
  );
  const old = { tab: "Old", columns: ["Name", "Column B", "Name (2)"] };
  const saveAtOnce = async (name: string) => {
    // What was saved is on the screen before the tab is read for the first time.
    const firstRead = page.waitForResponse("**/api/tables");
    const panel = await openPanel(page, name);
    await firstRead;
    await expect(panel.getByText("3 columns")).toBeVisible();
    const letGo = await holdNextRead(page);
    await choose(panel, "Tab", "Old");
    await panel.getByRole("button", { name: "Save", exact: true }).click();
    await expect(panel.getByText("Loading columns…")).toBeVisible();
    letGo();
    return panel;
  };

  const read = await saveAtOnce("GOOGLE_SHEETS_READ_1");
  await expect(read).toBeHidden();
  expect((await savedStep(page, "read")).settings).toMatchObject({ seen: old });

  // A step that cannot be saved has the columns too, so it can be put right.
  const add = await saveAtOnce("GOOGLE_SHEETS_ADD_1");
  await expect(add.getByText("3 columns")).toBeVisible();
  await expect(
    add.getByText("“Status” is missing from this tab."),
  ).toBeVisible();
});

test("without the key for Google's window, the panel says that it is missing", async ({
  signedIn,
}) => {
  const page = await signedIn("unset");
  const choice = googleChoice("asha@example.com");
  choice.login.browser = null;
  await playGoogle(page, { choice });
  await openPage(page, { steps: [aStep("read", "google-sheets-read")] });
  const panel = await openPanel(page, "GOOGLE_SHEETS_READ_1");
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
  const columns = panel.getByRole("button", { name: /^Only changes in/ });
  await expect(columns).toHaveText("Status");
  await columns.click();
  const list = page.getByRole("dialog", { name: "Only changes in these" });
  await expect(list.getByRole("checkbox", { name: "Status" })).toBeChecked();
  await list.getByRole("checkbox", { name: "Name" }).click();
  await list.getByRole("button", { name: "Done" }).click();
  await expect(list).toBeHidden();
  await save(panel);
  expect((await savedStep(page, "watch")).settings).toMatchObject({
    columns: ["Status", "Name"],
  });
});

test("a column that is gone is taken out of the list, or all of them are", async ({
  signedIn,
}) => {
  const page = await signedIn("several");
  const google = await setUp(
    page,
    aStep("watch", "google-sheets-trigger", {
      ...chosen,
      on: "changed",
      columns: ["phone no.", "Name"],
    }),
  );
  const leads = google.files[LEADS]?.tabs[0];
  if (!leads) throw new Error("No tab");
  leads.names = ["Name", "State"];

  const panel = await openPanel(page, "GOOGLE_SHEETS_TRIGGER_1");
  const columns = panel.getByRole("button", { name: /^Only changes in/ });
  const list = page.getByRole("dialog", { name: "Only changes in these" });
  await expect(
    panel.getByText("“phone no.” is missing from this tab."),
  ).toBeVisible();
  await panel.getByRole("button", { name: "Save" }).click();
  await expect(
    panel.getByText("The tab has no column “phone no.”."),
  ).toBeVisible();

  await columns.click();
  await list.getByRole("checkbox", { name: "phone no. (not found)" }).click();
  await list.getByRole("checkbox", { name: "State" }).click();
  // Escape closes the list, and not the panel below it.
  await page.keyboard.press("Escape");
  await expect(list).toBeHidden();
  await expect(columns).toHaveAccessibleName(
    "Only changes in these columns: Name, State",
  );
  await save(panel);
  expect((await savedStep(page, "watch")).settings).toMatchObject({
    columns: ["Name", "State"],
  });

  await openPanel(page, "GOOGLE_SHEETS_TRIGGER_1");
  await columns.click();
  await list.getByRole("button", { name: "Every column" }).click();
  await list.getByRole("button", { name: "Done" }).click();
  await expect(columns).toHaveText("Every column");
  await save(panel);
  const { settings } = await savedStep(page, "watch");
  expect(settings.columns ?? []).toEqual([]);
});
