import type { Page } from "@playwright/test";
import type { Database } from "@z8x/adapters/postgres";
import { prepareVersion } from "@z8x/core/references";
import { nodes } from "@z8x/nodes";
import { addPastRuns, type PastRun } from "../past-runs";
import type { Person } from "./settings";
import { addWorkflow, draftOf, expect, test } from "./setup";

const CITIES = [
  "Delhi",
  "Mumbai",
  "Pune",
  "Jaipur",
  "Surat",
  "Kochi",
  "Indore",
  "Nagpur",
];
const spreadsheetId = "1AbCdEfGhIjKlMnOpQrStUvWxYz0123456789-_AbCdE";
const mailOf = (city: string) => `mail-${city.toLowerCase()}`;

/** Sends an email for each changed order, to the team of its city. */
async function addOrders(database: Database, person: Person) {
  const draft = draftOf(
    [
      [
        "sheet",
        "google-sheets-trigger",
        "Orders_sheet",
        { spreadsheetId, sheetId: "0" },
      ],
      [
        "city",
        "switch",
        "Route_by_city",
        {
          cases: CITIES.map((name) => ({
            id: name.toLowerCase(),
            name,
            value: "@<sheet.row.City>@",
            operator: "equals",
            compareTo: name,
          })),
        },
      ],
      ...CITIES.map((city): [string, string, string, object] => [
        mailOf(city),
        "gmail-send",
        `Mail_${city}`,
        { to: ["team@example.com"], subject: "An order", body: "It changed." },
      ]),
    ],
    [
      "sheet > city",
      ...CITIES.map((city) => `city:${city.toLowerCase()} > ${mailOf(city)}`),
    ],
  );
  for (const step of draft.steps) {
    if (step.type !== "switch") step.connectionId = "a-login";
  }
  const added = await addWorkflow(database, person, draft, "Order updates");
  const { workspaceId, workflowId } = added;
  const { id: activeVersionId } = await database.workflowVersion.create({
    data: {
      workspaceId,
      workflowId,
      number: 1,
      document: prepareVersion(draft, nodes),
    },
  });
  await database.workflow.update({
    where: { id: workflowId },
    data: { activeVersionId },
  });
  return { ...added, dashboard: `${added.path}/dashboard` };
}

const daysAgo = (days: number, time = "08:30:00") =>
  `${new Date(Date.now() - days * 86_400_000).toISOString().slice(0, 10)}T${time}Z`;

/** The run of an order in this city. With a `reason`, its email failed. */
const order = (
  name: string,
  city: string,
  at: string,
  reason?: string,
): PastRun => ({
  at,
  name,
  startNode: "sheet",
  status: reason ? "failed" : "succeeded",
  activeMs: 2_300,
  steps: {
    sheet: { ms: null, kept: { change: "changed" } },
    city: { way: city.toLowerCase(), ms: 20 },
    [mailOf(city)]: {
      ms: 2_100,
      kept: { to: `${city.toLowerCase()}@example.com` },
      ...(reason && { error: reason }),
    },
  },
});

const FULL = "Gmail won't accept more emails from this account today";
/** Two looks at the sheet with several orders, and six single ones. */
const someOrders = () => [
  ...[9, 8, 7, 6, 5, 4].map((days) =>
    order(`Z-10${days}`, "Delhi", daysAgo(days)),
  ),
  order("Z-201", "Delhi", daysAgo(3)),
  order("Z-202", "Nagpur", daysAgo(3), FULL),
  order("Z-203", "Mumbai", daysAgo(3)),
  order("Z-301", "Mumbai", daysAgo(2)),
  order("Z-302", "Pune", daysAgo(2)),
];

const section = (page: Page, name: string) =>
  page.getByRole("region", { name });

test("the dashboard says how the workflow is doing", async ({
  signedIn,
  database,
}) => {
  const page = await signedIn("board");
  const orders = await addOrders(database, "board");
  await addPastRuns(database, orders, someOrders());

  await page.goto("/workflows");
  await page.getByRole("link", { name: "Dashboard of Order updates" }).click();
  await expect(page).toHaveURL(orders.dashboard);
  await expect(
    page.getByRole("heading", { name: "Order updates" }),
  ).toBeVisible();
  await expect(page.getByText("Active", { exact: true })).toBeVisible();
  await expect(page.getByText("90.9%")).toBeVisible();
  await expect(section(page, "Workflow results")).toContainText(
    /emails sent\s*10/,
  );
  await expect(section(page, "Daily runs")).toContainText("10 successful");
  await expect(section(page, "Run time")).toContainText("2.3s");

  await page.getByRole("link", { name: "Open editor" }).click();
  await expect(page).toHaveURL(orders.path);
  await page.getByRole("link", { name: "Dashboard", exact: true }).click();
  await expect(page).toHaveURL(orders.dashboard);
});

test("a failure leads to its path, and a run leads back to the same view", async ({
  signedIn,
  database,
}) => {
  const page = await signedIn("looker");
  const orders = await addOrders(database, "looker");
  const ids = await addPastRuns(database, orders, someOrders());
  // One of them still has its content.
  const version = await database.workflowVersion.findFirstOrThrow({
    where: { workflowId: orders.workflowId },
  });
  await database.run.create({
    data: {
      id: ids[7],
      workspaceId: orders.workspaceId,
      workflowId: orders.workflowId,
      workflowVersionId: version.id,
      startNode: "sheet",
      triggerData: [{}],
      status: "failed",
      startedAt: new Date(),
      finishedAt: new Date(),
    },
  });
  await page.goto(orders.dashboard);

  const steps = section(page, "Workflow steps");
  await expect(steps.getByRole("tab", { selected: true })).toHaveText(
    /Delhi 7/,
  );
  await section(page, "What went wrong")
    .getByRole("button", { name: "Show Nagpur" })
    .click();
  await expect(steps.getByRole("tab", { selected: true })).toHaveText(
    /Nagpur 1/,
  );
  await expect(steps.getByText("Mail_Nagpur")).toBeVisible();
  // With many paths, one is found by its name.
  await steps.getByRole("button", { name: "All paths" }).click();
  await page.getByRole("searchbox", { name: "Find a path" }).fill("mum");
  await page.getByRole("button", { name: /^Mumbai/ }).click();
  await expect(steps.getByText("Mail_Mumbai")).toBeVisible();

  const runs = section(page, "Latest runs");
  await expect(runs.getByText("1–5 of 8 groups · 11 runs")).toBeVisible();
  await runs.getByRole("link", { name: "Failed" }).click();
  await expect(runs.getByText("1–1 of 1 run", { exact: true })).toBeVisible();
  const group = runs.getByRole("button", { name: /3 rows changed/ });
  await expect(group).toContainText("2 worked, 1 failed");
  await group.click();
  await expect(runs.getByText("Z-201")).toBeVisible();
  await expect(runs.getByText("Run deleted")).toHaveCount(2);
  await page.reload();
  await expect(runs.getByText("Z-201")).toBeVisible();
  const view = page.url();
  await runs.getByRole("link", { name: "View run" }).click();
  await expect(page).toHaveURL(/\/executions\//);
  await page.getByRole("link", { name: "Back to the dashboard" }).click();
  await expect(page).toHaveURL(view);
  await expect(runs.getByText("Z-201")).toBeVisible();
  await expect(steps.getByText("Mail_Mumbai")).toBeVisible();
});

test("a person chooses the days", async ({ signedIn, database }) => {
  const page = await signedIn("cases");
  const orders = await addOrders(database, "cases");
  await addPastRuns(database, orders, someOrders());
  await page.goto(orders.dashboard);
  await page.getByRole("button", { name: "Last 30 days" }).click();
  const dialog = page.getByRole("dialog", { name: "Choose a period" });
  await expect(dialog.getByRole("status")).toHaveText("30 days · Daily runs");
  await dialog.getByRole("button", { name: "Last 6 months" }).click();
  await expect(dialog.getByRole("status")).toContainText("Monthly runs");

  const [from = "", to = ""] = [daysAgo(3), daysAgo(2)].map((day) =>
    day.slice(0, 10),
  );
  await dialog.getByLabel("First day").fill("2001-01-01");
  await expect(dialog.getByRole("button", { name: "Apply" })).toBeDisabled();
  await dialog.getByLabel("First day").fill(from);
  await dialog.getByLabel("Last day").fill(to);
  await expect(dialog.getByRole("status")).toHaveText("2 days · Daily runs");
  await dialog.getByRole("button", { name: "Apply" }).click();
  await expect(dialog).toBeHidden();
  await expect(page).toHaveURL(`${orders.dashboard}?from=${from}&to=${to}`);
  await expect(section(page, "Latest runs")).toContainText(
    "1–2 of 2 groups · 5 runs",
  );

  await page.goto(`${orders.dashboard}?period=today`);
  await expect(page.getByText("No runs in this period.")).toBeVisible();
  await expect(page.getByText("No failed runs in this period.")).toBeVisible();
});
