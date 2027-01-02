import { type Database, savePayment } from "@z8x/adapters/postgres";
import type { Person } from "./settings";
import {
  addWorkflow,
  draftOf,
  expect,
  test,
  titles,
  workspaceOf,
} from "./setup";

const DAY_MS = 86_400_000;
const inDays = (days: number) => new Date(Date.now() + days * DAY_MS);

const ended = async (database: Database, person: Person, plan?: string) =>
  database.workspace.update({
    where: { id: await workspaceOf(database, person) },
    data: { plan, paidUntil: inDays(-1) },
  });

const pay = async (
  database: Database,
  person: Person,
  plan: "basic" | "ai-own-key",
) =>
  savePayment(database, {
    workspaceId: await workspaceOf(database, person),
    source: "by-hand",
    sourceId: crypto.randomUUID(),
    plan,
    amountPaise: 200_000,
    paidAt: new Date(),
    startsAt: new Date(),
    endsAt: inDays(30),
    note: "Agreed on the phone",
  });

test("Settings leads to the plan, which begins as a trial", async ({
  signedIn,
  database,
}) => {
  const page = await signedIn("trial");
  await page.goto("/settings");
  await page.getByRole("link", { name: "See your plan" }).click();
  await expect(page).toHaveURL("/settings/plan");
  const content = page.getByRole("main").last();
  await expect(content).toContainText("It is free until");
  await expect(content).toContainText("0 of 1,000");
  await expect(content).toContainText("0 of 500");
  await expect(content).toContainText("Nothing was paid yet.");
  const plans = content.locator("h3").filter({ hasNotText: "How to pay" });
  await expect(plans).toHaveText(["Free trial", "Basic", "AI, own key"]);
  await expect(content.getByText("Your plan", { exact: true })).toHaveCount(1);

  await pay(database, "trial", "ai-own-key");
  await page.reload();
  await expect(content).toContainText("Without another payment");
  await expect(content).toContainText("₹2,000");
  await expect(content).toContainText("Paid by hand on");
  await expect(plans).toHaveText(["Basic", "AI, own key"]);
  // The owner's note is not for the customer.
  await expect(content).not.toContainText("on the phone");
});

test("a person sees only the payments of their own workspace", async ({
  signedIn,
  database,
}) => {
  const [mine, theirs] = [await signedIn("payer"), await signedIn("nonpayer")];
  await pay(database, "payer", "basic");
  await mine.goto("/settings/plan");
  await expect(mine.getByText("₹2,000")).toBeVisible();
  await theirs.goto("/settings/plan");
  await expect(theirs.getByText("Nothing was paid yet.")).toBeVisible();
  await expect(theirs.getByText("₹2,000")).toHaveCount(0);
});

test("once the trial has ended, every page says so, and nothing can be tried out", async ({
  signedIn,
  database,
}) => {
  const page = await signedIn("lapsed");
  const draft = draftOf(
    [
      ["a", "manual-trigger", "MANUAL_TRIGGER_1"],
      ["b", "format-text", "FORMAT_TEXT_1", { text: "Hello" }],
    ],
    ["a > b"],
  );
  const { path, workflowId } = await addWorkflow(database, "lapsed", draft);
  const line = page.getByText("Your free trial has ended.");
  await page.goto("/workflows");
  await expect(titles(page)).toHaveCount(1);
  await expect(line).toHaveCount(0);

  await ended(database, "lapsed");
  for (const place of [
    "/workflows",
    "/credentials",
    "/executions",
    "/settings",
    "/profile",
    "/settings/plan",
  ]) {
    await page.goto(place);
    await expect(line).toBeVisible();
    // The line takes its room from the page, which still fits the window.
    const isTooTall = await page.evaluate(
      "document.documentElement.scrollHeight > window.innerHeight",
    );
    expect(isTooTall).toBe(false);
  }

  await page.goto(path);
  await expect(line).toBeVisible();
  await page.getByRole("button", { name: "Test workflow" }).click();
  await expect(
    page.getByText("Your plan has ended, so the workflow was not started."),
  ).toBeVisible();
  await page.getByRole("link", { name: "Choose a plan" }).click();
  await expect(page).toHaveURL("/settings/plan");
  await expect(page.getByText("It ended on")).toBeVisible();

  await pay(database, "lapsed", "basic");
  await page.goto(path);
  await expect(line).toHaveCount(0);
  await page.getByRole("button", { name: "Test workflow" }).click();
  await expect(
    page.getByText('Workflow "Unpaid bills" executed'),
  ).toBeVisible();
  // No worker takes it here, and the health address would report that.
  await database.run.deleteMany({ where: { workflowId } });
});

test("a page that is still open says that the plan has ended meanwhile", async ({
  signedIn,
  database,
}) => {
  const page = await signedIn("meanwhile");
  await database.workspace.update({
    where: { id: await workspaceOf(database, "meanwhile") },
    data: { plan: "basic", paidUntil: new Date(Date.now() + 4_000) },
  });
  await page.goto("/workflows");
  const line = page.getByText("Your plan has ended.");
  await expect(line).toHaveCount(0);
  await page.waitForTimeout(4_500);
  await page.getByRole("link", { name: "Credentials" }).click();
  await expect(line).toBeVisible();
});

test("a page that is still open hears of the payment when the person comes back", async ({
  signedIn,
  database,
}) => {
  const page = await signedIn("returned");
  const { path } = await addWorkflow(
    database,
    "returned",
    draftOf([["a", "manual-trigger", "MANUAL_TRIGGER_1"]], []),
  );
  const line = page.getByText("has ended.");
  const notice = page.getByText("Your plan ended on");
  await page.goto(path);
  await page.getByRole("button", { name: "Publish" }).click();
  await expect(page.getByText("Published", { exact: true })).toBeVisible();
  await ended(database, "returned", "basic");
  await page.reload();
  await expect(line).toBeVisible();
  await expect(notice).toBeVisible();

  await pay(database, "returned", "basic");
  await page.evaluate("window.dispatchEvent(new Event('focus'))");
  await expect(line).toHaveCount(0);
  await expect(notice).toHaveCount(0);
});

test("Basic does not take a workflow with an AI step", async ({
  signedIn,
  database,
}) => {
  const page = await signedIn("thrifty");
  await ended(database, "thrifty", "basic");
  await pay(database, "thrifty", "basic");
  const { path } = await addWorkflow(
    database,
    "thrifty",
    draftOf(
      [
        ["a", "manual-trigger", "MANUAL_TRIGGER_1"],
        ["b", "ai", "AI_1", { prompt: "Say hello" }],
      ],
      ["a > b"],
    ),
  );
  await page.goto(path);
  await page.getByRole("button", { name: "Publish" }).click();
  await expect(
    page
      .getByRole("region", { name: /cannot be published yet/ })
      .getByText("“AI 1” uses AI, which is not in your plan “Basic”."),
  ).toBeVisible();
});
