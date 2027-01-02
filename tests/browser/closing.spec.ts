import type { Page } from "@playwright/test";
import { addPastRuns } from "../past-runs";
import { addPublished, draftOf, expect, pick, test, titles } from "./setup";

const PHONE = { width: 390, height: 844 };
const daysAgo = (days: number) =>
  new Date(Date.now() - days * 86_400_000).toISOString();
const tab = (page: Page, name: string) =>
  page
    .getByRole("navigation", { name: "Workflows" })
    .getByRole("link", { name });

const offers = draftOf(
  [
    ["order", "webhook-trigger", "Order"],
    [
      "mail",
      "gmail-send",
      "Send_offer",
      { to: ["a@example.com"], subject: "An offer", body: "For you." },
    ],
  ],
  ["order > mail"],
);

test("a person pauses, resumes and closes a workflow in the list", async ({
  signedIn,
  database,
}) => {
  const page = await signedIn("closer");
  const diwali = await addPublished(database, "closer", [offers], "Diwali");
  await addPublished(database, "closer", [offers], "Order updates");
  // Two months ago, so today's usual period has none of them.
  const mail = { kept: { to: "a@example.com" }, ms: 1_000 };
  await addPastRuns(
    database,
    diwali,
    [62, 61, 60].map((days) => ({ at: daysAgo(days), steps: { mail } })),
  );
  // A change that nobody published.
  await database.workflow.update({
    where: { id: diwali.workflowId },
    data: { draft: { ...offers, steps: offers.steps.slice(0, 1), lines: [] } },
  });

  await page.goto("/workflows");
  await expect(tab(page, "Current")).toContainText("2");
  await expect(tab(page, "Closed")).toContainText("0");
  await expect(page.getByText("No runs yet")).toHaveCount(1);
  await expect(page.getByText(/^Last run \d+ \w+.* at \d\d:\d\d$/)).toHaveCount(
    1,
  );
  const active = page.getByText("Active", { exact: true });
  const question = page.getByRole("alertdialog");
  await expect(active).toHaveCount(2);
  await pick(page, "Diwali", "Pause");
  await question.getByRole("button", { name: "Pause" }).click();
  await expect(page.getByText("Paused", { exact: true })).toBeVisible();
  await expect(active).toHaveCount(1);
  await pick(page, "Diwali", "Resume");
  await expect(question).toContainText("has changes that are not published");
  await question.getByRole("button", { name: "Resume without them" }).click();
  await expect(page.getByText("Workflow resumed.")).toBeVisible();
  await expect(active).toHaveCount(2);

  await pick(page, "Diwali", "Close");
  await expect(question).toContainText("“Diwali” will never run again");
  await question.getByRole("button", { name: "Cancel" }).click();
  await expect(active).toHaveCount(2);
  await pick(page, "Diwali", "Close");
  await question.getByRole("button", { name: "Close workflow" }).click();
  await expect(page).toHaveURL("/workflows?tab=closed");
  await expect(tab(page, "Current")).toContainText("1");
  await expect(tab(page, "Closed")).toContainText("1");
  await expect(page.getByText("Closed today")).toBeVisible();
  await expect(page.getByRole("definition")).toHaveText(["3", "3", "1"]);

  // Its row leads to the dashboard, and so does the editor's old address.
  await page.getByText("Closed today").click();
  await expect(page).toHaveURL(diwali.dashboard);
  await page.goto(diwali.path);
  await expect(page).toHaveURL(diwali.dashboard);
  await expect(page.getByText("This workflow won’t run again.")).toBeVisible();
  await expect(page.getByRole("link", { name: "Open editor" })).toHaveCount(0);
  // It opens with the month of the last run.
  await expect(
    page.getByRole("region", { name: "Workflow results" }),
  ).toContainText(/emails sent\s*[1-3]/);
  await page.getByRole("link", { name: "Send_offer" }).click();
  await expect(page.getByRole("heading", { name: "Send_offer" })).toBeVisible();
  await expect(page.getByRole("link", { name: "Open editor" })).toHaveCount(0);
  await page.getByRole("link", { name: "Diwali" }).click();
  await page.getByRole("link", { name: "Closed workflows" }).click();
  await expect(page).toHaveURL("/workflows?tab=closed");

  await page.getByPlaceholder("Search workflows").fill("order");
  await expect(page).toHaveURL("/workflows?tab=closed&search=order");
  await expect(page.getByText("No closed workflow has “order”")).toBeVisible();
  await tab(page, "Current").click();
  await expect(titles(page)).toHaveCount(1);
  await tab(page, "Closed").click();
  await expect(titles(page)).toHaveCount(0);
  await page.getByPlaceholder("Search workflows").fill("");
  await expect(titles(page)).toHaveCount(1);

  await page.setViewportSize(PHONE);
  expect(
    await page.locator("html").evaluate((html) => html.scrollWidth),
  ).toBeLessThanOrEqual(PHONE.width);
  await pick(page, "Diwali", "Delete");
  await expect(page.getByRole("menuitem")).toHaveCount(0);
  await question.getByRole("button", { name: "Delete workflow" }).click();
  await expect(page.getByText("No closed workflows")).toBeVisible();
  await expect(tab(page, "Closed")).toContainText("0");
});

test("nobody sees the closed workflows of another workspace", async ({
  signedIn,
  database,
}) => {
  const page = await signedIn("closed");
  await signedIn("hidden");
  const theirs = await addPublished(database, "hidden", [offers], "Secret");
  await database.workflow.update({
    where: { id: theirs.workflowId },
    data: { closedAt: new Date() },
  });
  await page.goto("/workflows?tab=closed");
  await expect(page.getByText("No closed workflows")).toBeVisible();
  for (const path of [theirs.path, theirs.dashboard]) {
    await page.goto(path);
    await expect(page.getByText("Page not found")).toBeVisible();
  }
});
