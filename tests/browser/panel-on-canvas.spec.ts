import type { Locator, Page } from "@playwright/test";
import type { Database } from "@z8x/adapters/postgres";
import { postgresTableStore } from "@z8x/adapters/postgres/tables";
import type { WorkflowDraft } from "@z8x/core/contracts";
import { googleChoice, LEADS, playGoogle } from "./google-page";
import { expectText, pickerOf, save } from "./panels";
import { addWorkflow, draftOf, expect, test } from "./setup";

/** A form, two branches that come together again, and a step after them. */
const branching = (lastText: string) =>
  draftOf(
    [
      ["form", "google-form", "GOOGLE_FORM_1"],
      [
        "if",
        "condition",
        "CONDITION_1",
        { value: "a", operator: "equals", compareTo: "a" },
      ],
      ["yes", "format-text", "FORMAT_TEXT_1", { text: "Yes" }],
      ["no", "format-text", "FORMAT_TEXT_2", { text: "No" }],
      ["all", "combine-items", "COMBINE_ITEMS_1", { line: "@<if.result>@" }],
      ["last", "format-text", "FORMAT_TEXT_3", { text: lastText }],
    ],
    [
      "form > if",
      "if:true > yes",
      "if:false > no",
      "yes > all",
      "no > all",
      "all > last",
    ],
  );

const step = (page: Page, name: string) =>
  page
    .locator(".react-flow__node")
    .filter({ has: page.getByText(name, { exact: true }) });

async function open(page: Page, name: string): Promise<Locator> {
  await step(page, name).locator('[data-slot="base-node"]').dblclick();
  const panel = page.getByRole("dialog", { name, exact: true });
  await expect(panel).toBeVisible();
  return panel;
}

const settingsIn = async (database: Database, id: string, stepId: string) => {
  const { draft } = await database.workflow.findUniqueOrThrow({
    where: { id },
  });
  const { steps } = draft as WorkflowDraft;
  return steps.find((step) => step.id === stepId)?.settings;
};
const textOf = (panel: Locator) =>
  panel.getByRole("textbox", { name: "Text", exact: true });
const saveState = (page: Page) => page.locator("header").getByRole("status");

test("the picker offers the steps that run before this one", async ({
  signedIn,
  database,
}) => {
  const page = await signedIn("uday");
  const { path, workflowId } = await addWorkflow(
    database,
    "uday",
    branching("x"),
  );
  await page.goto(path);
  const offered = () =>
    pickerOf(page).getByRole("listitem").locator("span.step-source");

  // Not the other branch, which never runs together with this one.
  let panel = await open(page, "FORMAT_TEXT_1");
  await panel.getByRole("button", { name: "Select field" }).click();
  await expect(offered()).toHaveText(["GOOGLE_FORM_1", "CONDITION_1"]);
  await page.keyboard.press("Escape");
  await panel.getByRole("button", { name: "Close", exact: true }).click();
  await expect(panel).toBeHidden();

  panel = await open(page, "FORMAT_TEXT_3");
  await textOf(panel).fill("");
  await panel.getByRole("button", { name: "Select field" }).click();
  await expect(offered()).toHaveText([
    "GOOGLE_FORM_1",
    "CONDITION_1",
    "FORMAT_TEXT_1",
    "FORMAT_TEXT_2",
    "COMBINE_ITEMS_1",
  ]);
  await textOf(panel).pressSequentially("@<combine");
  await pickerOf(page)
    .getByRole("button", { name: /^Combined text/ })
    .click();
  await save(panel);
  await expect
    .poll(() => settingsIn(database, workflowId, "last"))
    .toMatchObject({ text: "@<all.text>@" });
  await expect(saveState(page)).toHaveText("Saved");
  await expect(step(page, "FORMAT_TEXT_3").getByRole("img")).toBeHidden();

  // A step of one branch may have no value here. Only the server can tell.
  await open(page, "FORMAT_TEXT_3");
  await textOf(panel).fill("@<format_text_1");
  await textOf(panel).press("Enter");
  await save(panel);
  await expect(step(page, "FORMAT_TEXT_3").getByRole("img")).toBeVisible();
  await open(page, "FORMAT_TEXT_3");
  await expect(textOf(panel)).toHaveAccessibleDescription(
    /can also be reached without it/,
  );
});

test("a new name shows in every panel, and undo takes it back", async ({
  signedIn,
  database,
}) => {
  const page = await signedIn("yash");
  const { path, workflowId } = await addWorkflow(
    database,
    "yash",
    branching("@<yes.text>@"),
  );
  await page.goto(path);
  const panel = await open(page, "FORMAT_TEXT_1");
  await panel.getByRole("button", { name: "Rename step" }).click();
  await page.getByLabel("Step name", { exact: true }).fill("WELCOME");
  await page.getByLabel("Step name", { exact: true }).press("Enter");
  await page.getByRole("button", { name: "Save", exact: true }).click();
  await expect(step(page, "WELCOME")).toBeVisible();

  const last = await open(page, "FORMAT_TEXT_3");
  await expectText(textOf(last), "@<WELCOME.text>@");
  // Nothing was changed, so closing does not ask.
  await last.getByRole("button", { name: "Close", exact: true }).click();
  await expect(last).toBeHidden();
  await page.keyboard.press("Control+z");
  await expect(step(page, "FORMAT_TEXT_1")).toBeVisible();
  await open(page, "FORMAT_TEXT_3");
  await expectText(textOf(last), "@<FORMAT_TEXT_1.text>@");
  expect(await settingsIn(database, workflowId, "last")).toEqual({
    text: "@<yes.text>@",
  });
});

test("the columns come from the worker, without Google's window", async ({
  signedIn,
  database,
}) => {
  const page = await signedIn("columns");
  const { path, workspaceId } = await addWorkflow(
    database,
    "columns",
    draftOf([
      [
        "read",
        "google-sheets",
        "GOOGLE_SHEETS_1",
        {
          spreadsheetId: LEADS,
          sheetId: "0",
          seen: {
            spreadsheet: "Leads 2026",
            tab: "Leads",
            columns: ["Name", "Phone no."],
          },
        },
      ],
    ]),
  );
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
  const choice = googleChoice("asha@example.com");
  choice.saved = choice.saved.map((login) => ({ ...login, id }));
  const google = await playGoogle(page, { choice });
  // The real web app asks, and the test answers as the worker does.
  await page.unroute("**/api/tables");
  const tables = postgresTableStore(database);
  await page.goto(path);
  const panel = await open(page, "GOOGLE_SHEETS_1");
  await expect
    .poll(async () => {
      const [asked] = await tables.take(1);
      if (!asked) return null;
      const columns = ["Name", "Phone no.", "City"];
      const tab = { id: "0", name: "Leads", columns };
      await tables.answer(asked, { name: "Leads 2026", tabs: [tab], tab });
      return asked;
    })
    .toMatchObject({
      workspaceId,
      connectionId: id,
      file: LEADS,
      tab: "0",
      headingRow: 1,
    });
  await expect(panel.getByText("0 of 3")).toBeVisible();
  expect(google.asked.logins).toEqual([]);
});

test("a broken reference is said under its field, and keys stay in the panel", async ({
  signedIn,
  database,
}) => {
  const page = await signedIn("zoya");
  const draft = branching("x");
  const condition = draft.steps[1];
  if (condition) condition.settings.compareTo = "@<gone.text>@";
  const { path, workflowId } = await addWorkflow(database, "zoya", draft);
  await page.goto(path);
  await expect(step(page, "CONDITION_1").getByRole("img")).toBeVisible();
  const panel = await open(page, "CONDITION_1");
  const value = panel.getByLabel("Value", { exact: true });
  await expect(value).toHaveAttribute("aria-invalid", "true");
  await expect(panel.getByLabel("Field", { exact: true })).toHaveAttribute(
    "aria-invalid",
    "false",
  );

  // The canvas behind it does not hear these.
  await panel.getByRole("button", { name: "Save" }).focus();
  await page.keyboard.press("Delete");
  await page.keyboard.press("Control+z");
  await expect(page.locator(".react-flow__node")).toHaveCount(6);

  await value.fill("b");
  await save(panel);
  await expect(step(page, "CONDITION_1").getByRole("img")).toBeHidden();
  await expect
    .poll(() => settingsIn(database, workflowId, "if"))
    .toMatchObject({ compareTo: "b" });
});

test("what is behind a panel or window is dimmed, always as much", async ({
  signedIn,
  database,
}) => {
  const page = await signedIn("dimmed");
  await page.setViewportSize({ width: 1440, height: 800 });
  const { path } = await addWorkflow(
    database,
    "dimmed",
    draftOf([["ask", "http-request", "HTTP_REQUEST_1"]], []),
  );
  await page.goto(path);
  const behind = page.locator('[data-slot$="-overlay"]').last();
  const dimmed = ["rgba(0, 0, 0, 0.5)", "rgba(0, 0, 0, 0.6)"];

  for (const theme of ["light", "dark"]) {
    await page.evaluate((theme) => localStorage.setItem("theme", theme), theme);
    await page.reload();
    const colour = dimmed[theme === "dark" ? 1 : 0] ?? "";

    await page.getByRole("button", { name: "Add nodes" }).click();
    await expect(behind).toHaveAttribute("data-slot", "sheet-overlay");
    await expect(behind).toHaveCSS("background-color", colour);
    await page.keyboard.press("Escape");
    await expect(behind).toBeHidden();

    const panel = await open(page, "HTTP_REQUEST_1");
    await expect(behind).toHaveAttribute("data-slot", "dialog-overlay");
    await expect(behind).toHaveCSS("background-color", colour);

    // Saving closes the card, so the panel moves, and its pop-up with it.
    await panel.getByRole("button", { name: "Options", exact: true }).click();
    await panel.getByRole("button", { name: "Save" }).click();
    const popUp = page.locator('[data-slot="problem-box"]');
    const url = panel.locator(".setting[data-problem]");
    const leftOf = async (of: Locator) => (await of.boundingBox())?.x ?? -1;
    await expect
      .poll(async () => Math.abs((await leftOf(popUp)) - (await leftOf(url))))
      .toBeLessThan(2);
    // One line, which ends above the next field.
    const next = panel.getByLabel("Timeout (seconds)");
    const [shown, below] = [
      await popUp.boundingBox(),
      await next.boundingBox(),
    ];
    if (!shown || !below) throw new Error("Nothing to see");
    expect(shown.y + shown.height).toBeLessThanOrEqual(below.y);

    await panel.getByLabel("Endpoint URL").fill("https://example.com");
    await panel.getByRole("button", { name: "Close", exact: true }).click();
    await expect(behind).toHaveAttribute("data-slot", "alert-dialog-overlay");
    await expect(behind).toHaveCSS("background-color", colour);
    await page.getByRole("button", { name: "Close without saving" }).click();
    await expect(behind).toBeHidden();
  }
});
