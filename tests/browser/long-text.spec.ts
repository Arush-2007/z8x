import type { Page } from "@playwright/test";
import { orders, post, publishReal } from "../real-workflow";
import { addRun } from "./runs";
import { addWorkflow, draftOf, expect, test, workspaceOf } from "./setup";

const NAME = "Send every new order of the shop to the people in the storehouse";
const PHONE = { width: 390, height: 844 };
const COMPUTER = { width: 1440, height: 900 };

const dotsOf = (page: Page, label: string) =>
  page.getByRole("button", { name: `Show full ${label}`, exact: true });

test("text that does not fit ends in dots, and they show all of it", async ({
  signedIn,
  database,
}) => {
  const page = await signedIn("wordy");
  const errors: string[] = [];
  page.on("pageerror", (error) => errors.push(error.message));
  page.on("console", (message) => {
    if (message.type() === "error") errors.push(message.text());
  });
  await addWorkflow(database, "wordy", draftOf([]), "Bills");
  const { path } = await addWorkflow(database, "wordy", draftOf([]), NAME);
  await page.goto("/workflows");
  const dots = dotsOf(page, "name");
  const popup = page.getByRole("dialog", { name: "Name" });

  // It fits, so nothing opens.
  await expect(page.getByText(NAME)).toBeVisible();
  await expect(dots).toHaveCount(0);

  // Only the long one of the two has dots.
  await page.setViewportSize(PHONE);
  await expect(dots).toHaveCount(1);
  await dots.click();
  await expect(popup.getByText(NAME, { exact: true })).toBeVisible();
  await expect(popup.getByText(NAME)).toBeInViewport({ ratio: 1 });
  // The popup is not a part of the row, and neither is what lies behind it.
  await popup.getByText(NAME).click();
  await page.mouse.click(5, 5);
  await expect(popup).toBeHidden();
  await expect(page).toHaveURL("/workflows");

  // With the keyboard alone.
  await expect(dots).toBeFocused();
  await page.keyboard.press("Enter");
  await expect(popup).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(popup).toBeHidden();
  await expect(dots).toBeFocused();
  await expect(page).toHaveURL("/workflows");

  await page.setViewportSize(COMPUTER);
  await expect(dots).toHaveCount(0);
  await page.setViewportSize(PHONE);
  await expect(dots).toHaveCount(1);
  // A click on the rest of the row still opens the workflow.
  await page.getByText(NAME).click();
  await expect(page).toHaveURL(path);
  await expect(dots).toHaveCount(1);
  await dots.click();
  await expect(popup.getByText(NAME, { exact: true })).toBeVisible();
  await popup.getByRole("button", { name: "Close" }).last().click();

  // The dots of a text that gets shorter go away.
  await page.getByTitle("Rename").click({ position: { x: 5, y: 5 } });
  await page.getByRole("textbox", { name: "Workflow name" }).fill("Orders");
  await page.keyboard.press("Enter");
  await expect(page.getByTitle("Rename")).toHaveText("Orders");
  await expect(dots).toHaveCount(0);
  expect(errors).toEqual([]);
});

test("the runs and the side bar use the same dots", async ({
  signedIn,
  database,
}) => {
  const page = await signedIn("words");
  const workspaceId = await workspaceOf(database, "words");
  const owner = "Venkatanarasimharajuvaripeta Lakshmi Narayana Rao";
  await database.user.updateMany({
    where: { members: { some: { workspaceId } } },
    data: { name: owner },
  });
  const workflow = await publishReal(
    database,
    workspaceId,
    [post("bank")],
    ["order > bank"],
    { name: NAME },
  );
  const runId = await addRun(database, workflow, orders(1), {
    status: "failed",
    startedAt: new Date(),
    finishedAt: new Date(),
  });

  await page.goto("/executions");
  const popup = page.getByRole("dialog");
  await dotsOf(page, "name").click();
  await expect(popup.getByText(owner, { exact: true })).toBeVisible();
  await page.keyboard.press("Escape");
  // The rest of it still opens the menu.
  await page.getByRole("button", { name: owner }).click();
  await expect(page.getByRole("menuitem", { name: "Profile" })).toBeVisible();
  await page.keyboard.press("Escape");

  await page.setViewportSize(PHONE);
  await dotsOf(page, "details").click();
  await expect(popup.getByText(`${NAME} • Started`)).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(page).toHaveURL("/executions");

  await page.goto(`/executions/${runId}`);
  await dotsOf(page, "workflow").last().click();
  // What is a link in the line is one in the popup.
  await popup.getByRole("link", { name: NAME }).click();
  await expect(page).toHaveURL(`/workflows/${workflow.workflowId}`);
});
