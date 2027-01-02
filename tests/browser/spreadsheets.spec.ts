import { readFileSync } from "node:fs";
import type { Page } from "@playwright/test";
import type { Database } from "@z8x/adapters/postgres";
import { monthDeletedFrom, monthName } from "@z8x/core/dates";
import { addPastRuns } from "../past-runs";
import { readWorkbook } from "../read-workbook";
import { startWorker } from "./runs";
import type { Person } from "./settings";
import { addPublished, draftOf, expect, test } from "./setup";

let stopWorker = async () => {};
test.beforeAll(({ database }) => {
  stopWorker = startWorker(database, {});
});
test.afterAll(() => stopWorker());

/** The month before this one in India, such as `2026-11`. */
const monthBefore = () => {
  const day = new Date(Date.now() + 5.5 * 3_600_000);
  day.setUTCDate(0);
  return day.toISOString().slice(0, 7);
};

async function addOrders(database: Database, person: Person, name: string) {
  const workflow = await addPublished(
    database,
    person,
    [draftOf([["order", "webhook-trigger", "Order"]])],
    name,
  );
  const order = (customer: string, number: number) => ({
    at: `${monthBefore()}-12T08:30:00Z`,
    name: `Z-${number}`,
    steps: {
      order: { ms: null, gave: [{ body: { customer, number, paid: true } }] },
    },
  });
  await addPastRuns(database, workflow, [
    order("Asha", 1040),
    order("Ravi", 1041),
  ]);
  return workflow;
}

/** Clicks a line, and opens the file that comes. */
async function download(page: Page, name: string | RegExp) {
  const waiting = page.waitForEvent("download");
  await page.getByRole("button", { name }).click();
  const file = await waiting;
  return {
    name: file.suggestedFilename(),
    tabs: readWorkbook(readFileSync(await file.path())),
  };
}

test("the runs of a month are downloaded from the dashboard, or from the email", async ({
  signedIn,
  database,
}) => {
  const page = await signedIn("month");
  const workflow = await addOrders(database, "month", "Order: updates / 1");
  await addOrders(database, "month", "बिल");
  const month = monthName(monthBefore());

  await page.goto(`${workflow.path}/dashboard`);
  await page.getByRole("button", { name: "Monthly spreadsheet" }).click();
  const dialog = page.getByRole("dialog", { name: "Monthly spreadsheet" });
  await expect(dialog).toContainText("No runs so far");
  await expect(dialog).toContainText(
    `${month} is deleted on ${monthDeletedFrom(monthBefore())}. We remind you by email on the 25th.`,
  );
  const { name, tabs } = await download(page, `Download ${month}`);
  expect(name).toBe(`Order updates 1 - ${month}.xlsx`);
  expect(tabs.map((tab) => tab.name)).toEqual(["Runs", "Order"]);
  expect(tabs[1]?.rows.map(([run, , ...others]) => [run, ...others])).toEqual([
    ["Run", "Result", "paid", "number", "customer"],
    ["Z-1040", "Succeeded", true, 1040, "Asha"],
    ["Z-1041", "Succeeded", true, 1041, "Ravi"],
  ]);
  await expect(dialog.getByRole("status")).toBeEmpty();

  await page.goto(`/workflows/spreadsheets?month=${monthBefore()}`);
  await expect(page.getByRole("heading", { level: 1 })).toHaveText(
    `Spreadsheets of ${month}`,
  );
  const answer = page.waitForResponse(/\/file$/);
  await download(page, /Download बिल/);
  // A browser on a server has no letters for such a file name.
  expect(await (await answer).headerValue("content-disposition")).toContain(
    `filename*=UTF-8''${encodeURIComponent(`बिल - ${month}.xlsx`)}`,
  );

  await page.goto("/workflows/spreadsheets?month=2020-01");
  await expect(page.getByText("is not there any more")).toBeVisible();
  await page.goto("/workflows/spreadsheets?month=soon");
  await expect(page.getByText("Page not found")).toBeVisible();
});
