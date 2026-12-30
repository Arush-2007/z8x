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

async function pickFile(page: Page, panel: Locator, name: string) {
  await spreadsheet(panel).click();
  await inPicker(page).getByRole("button", { name }).click();
  await expect(spreadsheet(panel)).toHaveText(name);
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
  await expect(spreadsheet(panel)).toHaveText("Leads 2026");
  await expect(page.locator(".picker-dialog")).toHaveCount(0);
  await expect(panel.getByText("Choose a spreadsheet")).toBeHidden();

  // The tab with a chart has no rows.
  await panel.getByRole("combobox", { name: "Tab" }).click();
  await expect(page.getByRole("option")).toHaveText(["Asha's leads", "Old"]);
  await page.getByRole("option", { name: "Asha's leads" }).click();
  await expect(panel.getByText("3 columns")).toBeVisible();
  await expect(panel.getByText("0 of 3 mapped")).toBeVisible();

  await panel.getByRole("button", { name: /configure columns/ }).click();
  const match = page.getByRole("dialog", { name: "Configure columns" });
  await match.getByLabel("Status").fill("New");
  await match.getByRole("button", { name: "Auto-map by name" }).click();
  // The columns of an earlier step are known before anything has run.
  await expect(match.getByLabel("Name", { exact: true })).toHaveValue(
    "@<GOOGLE_SHEETS_1.row.Name>@",
  );
  await expect(match.getByLabel("Status")).toHaveValue("New");
  await match.getByLabel("Phone no.").fill("");
  await match.getByLabel("Phone no.").pressSequentially("@<google_sheets_1");
  await expect(
    pickerOf(page).getByText("@<GOOGLE_SHEETS_1.row.Phone no.>@"),
  ).toBeVisible();
  await match.getByLabel("Phone no.").fill("");
  await match.getByRole("button", { name: "Done" }).click();
  await expect(panel.getByText("2 of 3 mapped")).toBeVisible();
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

  // It opens again without asking Google anything.
  google.asked.reads = [];
  await openPanel(page, "ADD_ROW");
  await expect(panel.getByRole("combobox", { name: "Tab" })).toHaveText(
    "Asha's leads",
  );
  await expect(panel.getByText("2 of 3 mapped")).toBeVisible();
  expect(google.asked.reads).toEqual([]);

  // Another spreadsheet has other columns. What was filled in stays in sight.
  await pickFile(page, panel, "Bills");
  await expect(panel.getByRole("combobox", { name: "Tab" })).toHaveText("All");
  await expect(
    panel.getByText("Not in the tab: “Status”, “Name”"),
  ).toBeVisible();
  await panel.getByRole("button", { name: "Save" }).click();
  await expect(
    panel.getByText("The tab has no column “Status”."),
  ).toBeVisible();
  await panel.getByRole("button", { name: /configure columns/ }).click();
  await match.getByRole("button", { name: "Remove Name" }).click();
  await choose(match, "New column for Status", "Amount");
  await match.getByRole("button", { name: "Done" }).click();
  await save(panel);
  expect((await savedStep(page, "add")).settings).toMatchObject({
    spreadsheetId: BILLS,
    sheetId: "0",
    values: { Amount: "New" },
  });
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
  await expect(panel.getByText("Position", { exact: true })).toBeVisible();
  await choose(panel, "Action", "Delete row");
  await expect(panel.getByText("Position", { exact: true })).toBeHidden();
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

test("a column that was renamed in the sheet is reported when it is read again", async ({
  signedIn,
}) => {
  const page = await signedIn("renamed");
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
  leads.names = ["Name", "Mobile", "State"];
  leads.title = "Leads";

  const panel = await openPanel(page, "GOOGLE_SHEETS_1");
  const column = panel.getByRole("combobox", { name: "Column" });
  await expect(column).toHaveText("Phone no.");
  await panel.getByRole("button", { name: "Reload columns" }).click();
  await expect(panel.getByRole("combobox", { name: "Tab" })).toHaveText(
    "Leads",
  );
  await expect(column).toHaveText("phone no. (not found)");
  await expect(column).toHaveAttribute("aria-invalid", "true");
  await expect(panel.getByText("Not in the tab: “Status”")).toBeVisible();
  await panel.getByRole("button", { name: "Save" }).click();
  await expect(
    panel.getByText("The tab has no column “phone no.”."),
  ).toBeVisible();

  await choose(panel, "Column", "Mobile");
  await panel.getByRole("button", { name: /configure columns/ }).click();
  const write = page.getByRole("dialog", { name: "Configure columns" });
  await choose(write, "New column for Status", "State");
  await write.getByRole("button", { name: "Done" }).click();
  await save(panel);
  expect((await savedStep(page, "update")).settings).toMatchObject({
    seen: { tab: "Leads", columns: ["Name", "Mobile", "State"] },
    updateConditions: [{ column: "Mobile", compareTo: "98" }],
    values: { State: "Called" },
  });

  google.files[LEADS]?.tabs.shift();
  await openPanel(page, "GOOGLE_SHEETS_1");
  await panel.getByRole("button", { name: "Reload columns" }).click();
  await expect(
    panel.getByText("The tab “Leads” no longer exists. Choose another one."),
  ).toBeVisible();
  // A name that is there twice, and one that is empty, as the steps know them.
  await choose(panel, "Tab", "Old");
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
      {
        ...aStep("read", "google-sheets", {
          ...chosen,
          action: "find",
        }),
        connectionId: "asha",
      },
    ],
  });
  const panel = await openPanel(page, "GOOGLE_SHEETS_1");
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
  await panel.getByRole("button", { name: "Reload columns" }).click();
  await expect.poll(() => google.asked.reads.length).toBe(2);
  await expect(panel.getByText("3 columns")).toBeVisible();
  await panel.getByRole("button", { name: "Close", exact: true }).click();
  await expect(panel).toBeHidden();

  await openPanel(page, "GOOGLE_SHEETS_1");
  await choose(panel, "Account", "ben@example.com");
  await expect(
    panel.getByText("Another account chose this spreadsheet."),
  ).toContainText("ben@example.com");
  google.person = "ben@example.com";
  const { [LEADS]: leads, ...others } = google.files;
  google.files = others;
  await panel.getByRole("button", { name: "Reload columns" }).click();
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
  const panel = await openPanel(page, "GOOGLE_SHEETS_1");
  await choose(panel, "Tab", "Show all tabs…");
  await expect(panel.getByText("3 columns")).toBeVisible();

  await choose(panel, "Account", "ben@example.com");
  google.person = "ben@example.com";
  google.files = {};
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
