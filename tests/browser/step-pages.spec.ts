import type { Page } from "@playwright/test";
import type { Database } from "@z8x/adapters/postgres";
import { addPastRuns, type PastRun } from "../past-runs";
import type { Person } from "./settings";
import { addPublished, draftOf, expect, test } from "./setup";

const tab = {
  spreadsheetId: "1AbCdEfGhIjKlMnOpQrStUvWxYz0123456789-_AbCdE",
  sheetId: "0",
  seen: {
    ...{ spreadsheet: "Shop orders", tab: "Orders", connectionId: "a-login" },
    columns: ["Order", "Status"],
  },
};
const drafts = ["An offer", "A better offer"].map((subject) =>
  draftOf(
    [
      ["sheet", "google-sheets-trigger", "Orders_sheet", tab],
      [
        "mail",
        "gmail-send",
        "Send_offer",
        { to: ["@<sheet.row.Order>@"], subject, body: "Hello" },
      ],
    ],
    ["sheet > mail"],
  ),
);

const daysAgo = (days: number) =>
  `${new Date(Date.now() - days * 86_400_000).toISOString().slice(0, 10)}T08:30:00Z`;

/** The run of a changed row, which sends an email to each name. */
const order = (row: number, at: string, ...names: string[]): PastRun => {
  const change = { change: "changed", changedColumns: ["Status"] };
  return {
    ...{ at, name: `Z-${row}`, startNode: "sheet", version: 2 },
    steps: {
      sheet: {
        ms: null,
        kept: { rowNumber: row, ...change },
        // The content of older runs is gone.
        ...(at > daysAgo(10) && {
          gave: [
            {
              ...{ rowNumber: row, ...change },
              row: { Order: `Z-${row}`, Status: "Shipped" },
            },
          ],
        }),
      },
      mail: names.map((name) => ({
        kept: { to: `${name}@example.com`, subject: "A better offer" },
        ...(name === "nobody" && { error: "The address does not exist." }),
      })),
    },
  };
};

const addOrders = async (database: Database, person: Person) => {
  const orders = await addPublished(database, person, drafts, "Order updates");
  await addPastRuns(database, orders, [
    order(3, daysAgo(20), "asha"),
    order(4, daysAgo(5), "asha", "ravi", "nobody"),
    order(5, daysAgo(2), "meera"),
    order(6, daysAgo(2), "ravi"),
  ]);
  return orders;
};
const section = (page: Page, name: string) =>
  page.getByRole("region", { name });

test("a step leads to its page, and its rows open in a popup", async ({
  signedIn,
  database,
}) => {
  const page = await signedIn("steps");
  const orders = await addOrders(database, "steps");
  await page.goto(`${orders.dashboard}?period=6m`);
  await page.getByRole("link", { name: "Orders_sheet" }).click();
  await expect(page).toHaveURL(`${orders.dashboard}/sheet?period=6m`);
  await expect(
    page.getByRole("heading", { name: "Orders_sheet" }),
  ).toBeVisible();

  const activity = section(page, "Sheet activity");
  await expect(activity).toContainText("2 rows changed: Status");
  await expect(activity).toContainText("1–3 of 3 lines · 4 runs");
  await activity.getByRole("button", { name: "Show runs" }).click();
  await expect(activity.getByText("Z-6", { exact: true })).toBeVisible();

  await activity.getByRole("button", { name: "View rows" }).click();
  const popup = page.getByRole("dialog", { name: "2 rows changed: Status" });
  await expect(popup.getByRole("row")).toHaveText([
    /Row\s*Order\s*Status/,
    /5\s*Z-5\s*Shipped \(changed\)/,
    /6\s*Z-6\s*Shipped \(changed\)/,
  ]);
  await popup.getByRole("button", { name: "Close" }).first().click();
  await expect(popup).toBeHidden();

  // The run of the oldest line was deleted.
  await activity.getByRole("button", { name: "View row" }).last().click();
  await expect(page.getByRole("dialog")).toContainText(
    "The content of this run was deleted, together with all runs of",
  );
  await page.keyboard.press("Escape");
  await page.getByRole("link", { name: "Order updates" }).click();
  await expect(page).toHaveURL(`${orders.dashboard}?period=6m`);
});

test("an email is found by its address, and a run leads back to it", async ({
  signedIn,
  database,
}) => {
  const page = await signedIn("mailer");
  const orders = await addOrders(database, "mailer");
  await page.goto(`${orders.dashboard}/mail`);
  const activity = section(page, "Email activity");
  await expect(activity).toContainText("1–4 of 6 emails");
  await activity.getByRole("link", { name: "Older emails" }).click();
  await expect(activity).toContainText("5–6 of 6 emails");

  const search = activity.getByRole("searchbox", {
    name: "Search email address",
  });
  await search.fill("RAVI");
  await expect(activity).toContainText("1–2 of 2 emails");
  await search.fill("nobody");
  await expect(activity).toContainText("1–1 of 1 email");
  await activity.getByRole("link", { name: "Failed 1" }).click();
  await expect(activity).toContainText("The address does not exist.");

  await expect(page).toHaveURL(/show=failed/);
  const [view = ""] = page.url().split("#");
  await activity.getByRole("link", { name: "View run" }).click();
  await expect(page).toHaveURL(/\/executions\//);
  await page.getByRole("link", { name: "Back to the step" }).click();
  await expect(page).toHaveURL(view);
  await expect(search).toHaveValue("nobody");

  await search.fill("asha");
  await expect(activity).toContainText(
    "Nothing fits this search and these filters.",
  );
});

test("the settings of before a change can be seen", async ({
  signedIn,
  database,
}) => {
  const page = await signedIn("setups");
  const orders = await addOrders(database, "setups");
  await page.goto(`${orders.dashboard}/mail`);
  const setup = section(page, "Email setup");
  await expect(setup).toContainText("A better offer");
  await expect(setup).toContainText("[Orders_sheet › Order]");
  await setup.getByRole("button", { name: /Latest/ }).click();
  await page.getByRole("link", { name: / – / }).click();
  await expect(setup).toContainText("An offer");
  await expect(setup).not.toContainText("A better offer");
  await expect(page).toHaveURL(/setup=1/);
});
