import type { Page } from "@playwright/test";
import type { WorkflowDraft } from "@z8x/core/contracts";
import { orders, publishReal } from "../real-workflow";
import { addRun, startWorker } from "./runs";
import { expect, test, workspaceOf } from "./setup";

// One after another, because they share a worker.
test.describe.configure({ mode: "default" });

let stopWorker = async () => {};
test.beforeAll(({ database }) => {
  stopWorker = startWorker(database, {});
});
test.afterAll(() => stopWorker());

const openWindow = async (page: Page) => {
  await page.getByRole("button", { name: "More actions" }).click();
  await page.getByRole("menuitem", { name: "Name each run" }).click();
  const dialog = page.getByRole("dialog", { name: "Name each run" });
  await expect(dialog).toBeVisible();
  return dialog;
};
const NEW_JOBS = { name: "New jobs" };

test("a person chooses what names the runs, and finds a run by it", async ({
  signedIn,
  database,
}) => {
  const page = await signedIn("named");
  const workspaceId = await workspaceOf(database, "named");
  const workflow = await publishReal(
    database,
    workspaceId,
    [["card", "format-text", { text: "Job @<order.body.number>@" }]],
    ["order > card"],
    NEW_JOBS,
  );
  const { workflowId } = workflow;
  await addRun(database, workflow, orders(1));
  const list = page.getByRole("list", { name: "Executions" });
  await page.goto("/executions");
  // Until it has its number, it shows when it started.
  await expect(list.getByText("New jobs_#1", { exact: true })).toBeVisible();

  await page.goto(`/workflows/${workflowId}`);
  const dialog = await openWindow(page);
  await expect(dialog.getByText("New jobs_#12")).toBeVisible();
  await expect(
    dialog.getByRole("radio", { name: "Number the runs 1, 2, 3" }),
  ).toBeChecked();
  await dialog.getByText("Use a value from the workflow").click();
  const save = dialog.getByRole("button", { name: "Save" });
  await expect(save).toBeDisabled();
  await dialog.getByRole("searchbox", { name: "Find a value" }).fill("number");
  await dialog.getByRole("button", { name: /^number/ }).click();
  await expect(dialog.getByText("Order › number")).toBeVisible();
  await expect(dialog.getByText("New jobs_1", { exact: true })).toBeVisible();
  await save.click();
  await expect(dialog).toBeHidden();
  await page.getByRole("button", { name: "Publish" }).click();
  await expect(page.getByText('Workflow "New jobs" published')).toBeVisible();

  const { activeVersion } = await database.workflow.findUniqueOrThrow({
    where: { id: workflowId },
    include: { activeVersion: true },
  });
  const document = activeVersion?.document as unknown as WorkflowDraft;
  expect(document.runName).toEqual({ stepId: "order", path: "body.number" });

  // It opens again with what was chosen.
  await expect(
    (await openWindow(page)).getByText("Order › number"),
  ).toBeVisible();

  const published = { ...workflow, workflowVersionId: activeVersion?.id ?? "" };
  await addRun(database, published, [{ body: { number: 2004 } }]);
  await page.goto(`/executions?status=succeeded&workflow=${workflowId}`);
  await expect(list.getByText("New jobs_#1", { exact: true })).toBeVisible();
  await list.getByText("New jobs_2004", { exact: true }).click();
  await expect(
    page.getByRole("heading", { name: "New jobs_2004" }),
  ).toBeVisible();
  await page.getByRole("link", { name: "Back to Executions" }).click();
  await expect(page).toHaveURL(
    `/executions?status=succeeded&workflow=${workflowId}`,
  );

  // A new name of the workflow holds for its old runs too.
  await database.workflow.update({
    where: { id: workflowId },
    data: { name: "Job cards" },
  });
  await page.reload();
  await expect(list.getByText("Job cards_2004", { exact: true })).toBeVisible();
});

test("a run gets its name while its page is open", async ({
  signedIn,
  database,
}) => {
  const page = await signedIn("unnamed");
  const workflow = await publishReal(
    database,
    await workspaceOf(database, "unnamed"),
    [["card", "format-text", { text: "J-7" }]],
    ["order > card"],
    { ...NEW_JOBS, runName: { stepId: "card", path: "text" } },
  );
  const { workflowId } = workflow;
  // No worker takes it before the page is open.
  const id = await addRun(database, workflow, orders(3), {
    status: "queued",
    wakeAt: new Date(Date.now() + 5_000),
  });
  await page.goto(`/executions/${id}`);
  await expect(page.getByRole("heading", { name: /^New jobs_/ })).toBeVisible();
  await expect(
    page.getByRole("heading", { name: "New jobs_J-7 and 2 more" }),
  ).toBeVisible({ timeout: 15_000 });

  // The step is deleted, so nothing can be published before another choice.
  await page.goto(`/workflows/${workflowId}`);
  const card = page
    .locator(".react-flow__node")
    .filter({ hasText: "Step card" });
  await card.click();
  await page.keyboard.press("Delete");
  await expect(card).toHaveCount(0);
  await page.getByRole("button", { name: "Publish" }).click();
  await expect(
    page.getByText(/comes from a step that no longer/),
  ).toBeVisible();
  const dialog = await openWindow(page);
  await expect(dialog.getByText(/Choose another one/)).toBeVisible();
  await expect(dialog.getByRole("button", { name: "Save" })).toBeDisabled();
  await dialog.getByText("Number the runs 1, 2, 3").click();
  await dialog.getByRole("button", { name: "Save" }).click();
  await page.getByRole("button", { name: "Publish" }).click();
  await expect(page.getByText('Workflow "New jobs" published')).toBeVisible();
});
