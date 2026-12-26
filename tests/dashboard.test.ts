import {
  countRuns,
  countSteps,
  listReasons,
  listRunGroups,
  type RunsShown,
  readDashboardWorkflow,
} from "@z8x/adapters/postgres";
import { workflowDraft } from "@z8x/core/contracts";
import { prepareVersion } from "@z8x/core/references";
import { nodes } from "@z8x/nodes";
import { afterAll, beforeAll, beforeEach, expect, test } from "vitest";
import { type DashboardView, readDashboard } from "../apps/web/dashboard/view";
import { database } from "../apps/web/database";
import { engineTest } from "./engine/setup";
import { addPastRuns, type PastRun } from "./past-runs";
import { publishReal, type Step } from "./real-workflow";

const t = engineTest();
beforeAll(async () => {
  await t.findUrl();
  // The web app's own code reads this database.
  process.env.DATABASE_URL = t.databaseUrl();
});
afterAll(() => database().$disconnect());
beforeEach(async () => {
  await t.database().workflow.deleteMany();
});

const DAYS = { from: "2026-12-01", to: "2026-12-24", timeZone: "Asia/Kolkata" };
/** For `readDashboard`, whose days have to be before the real today. */
const daysAgo = (days: number, time = "08:00:00") =>
  `${new Date(Date.now() - days * 86_400_000).toISOString().slice(0, 10)}T${time}Z`;

const mail = (id: string): Step => [
  id,
  "gmail-send",
  { to: ["asha@example.com"], subject: "Hello", body: "Hello" },
  "a-login",
];
const city = (id: string, name: string) => ({
  id,
  name,
  value: "@<order.body.city>@",
  operator: "equals",
  compareTo: name,
});
const sorted: [Step[], string[]] = [
  [
    ["city", "switch", { cases: [city("c1", "Delhi"), city("c2", "Mumbai")] }],
    mail("delhi"),
    mail("mumbai"),
  ],
  ["order > city", "city:c1 > delhi", "city:c2 > mumbai"],
];

const publish = async ([steps, lines]: [Step[], string[]]) =>
  publishReal(t.database(), await t.workspace(), steps, lines);
type Workflow = Awaited<ReturnType<typeof publish>>;
const add = (workflow: Workflow, runs: PastRun[]) =>
  addPastRuns(t.database(), workflow, runs);

async function show(
  workflow: Workflow,
  asked: Record<string, string> = {},
): Promise<DashboardView> {
  const view = await readDashboard(workflow, asked);
  if (!view) throw new Error("There is no such workflow");
  return view;
}
const byName = (view: DashboardView, name: string) => {
  const all = view.steps.flatMap(function inside(step): typeof view.steps {
    return [
      step,
      ...step.branches.flatMap(({ steps }) => steps.flatMap(inside)),
    ];
  });
  const found = all.find((step) => step.name === name);
  if (!found) throw new Error(`There is no ${name}`);
  return found;
};

const at = (day: string, time = "08:00:00") => `2026-12-${day}T${time}Z`;
const failedMail = { error: "Gmail is down" };

test("the days are those of the workspace, and both ends count", async () => {
  const workflow = await publish([[mail("a")], ["order > a"]]);
  await add(workflow, [
    { at: "2026-11-30T18:29:59Z" }, // 30 November, 23:59:59 in India
    { at: "2026-11-30T18:30:00Z" }, // 1 December
    { at: at("24", "18:29:59"), status: "failed" },
    { at: at("24", "18:30:00") }, // 25 December
  ]);
  const counted = await countRuns(
    t.database(),
    { ...workflow, ...DAYS },
    "day",
  );
  expect(counted).toMatchObject([
    { at: "2026-12-01T00:00", worked: 1, failed: 0 },
    { at: "2026-12-24T00:00", worked: 0, failed: 1 },
  ]);
});

test("each run is counted once, and only an ended one has a time", async () => {
  const workflow = await publish([[mail("a")], ["order > a"]]);
  const wait = { ms: 60_000, waitedFor: "approval" };
  await add(workflow, [
    { at: at("10"), activeMs: 4_000, steps: { a: [{}, {}, {}] } },
    { at: at("10"), activeMs: 2_000, status: "done_with_errors" },
    { at: at("10"), activeMs: 6_000, status: "failed", steps: { w: wait } },
    { at: at("10"), activeMs: 90_000, status: "stopped" },
    { at: at("10"), activeMs: 90_000, status: "waiting", steps: { w: wait } },
  ]);
  const days = { ...workflow, ...DAYS };
  expect(await countRuns(t.database(), days, "month")).toEqual([
    {
      at: "2026-12-01T00:00",
      worked: 1,
      failed: 2,
      open: 1,
      activeMs: 12_000,
      longestMs: 6_000,
      waitedMs: 60_000,
    },
  ]);
});

test("a step counts runs, and its emails one by one", async () => {
  const workflow = await publish([[mail("a")], ["order > a"]]);
  const to = (...people: string[]) => ({ kept: { to: people.join(", ") } });
  await add(workflow, [
    {
      at: at("10"),
      steps: {
        order: { ms: null },
        a: [
          to("asha@example.com", "ravi@example.com"),
          to("Asha@example.com"),
          { ...failedMail, wentOn: true },
        ],
      },
    },
    {
      at: at("11"),
      status: "failed",
      steps: { order: { ms: null }, a: failedMail },
    },
  ]);
  const { steps, lines, different } = await countSteps(
    t.database(),
    { ...workflow, ...DAYS },
    { countBy: {}, different: [{ stepId: "a", kept: "to", words: "people" }] },
  );
  const step = (id: string) => steps.find(({ stepId }) => stepId === id);
  expect(step("order")).toMatchObject({ ran: 2, failed: 0, averageMs: null });
  // Three emails of a second each in one run, and one in the other.
  expect(step("a")).toMatchObject({
    ran: 2,
    failed: 2,
    broke: 1,
    averageMs: 2_000,
  });
  expect(lines.find(({ stepId }) => stepId === "a")).toMatchObject({ done: 3 });
  expect(different).toContainEqual({ stepId: "a", words: "people", texts: 2 });
  expect(different).toContainEqual({ stepId: null, words: "people", texts: 2 });
});

test("no other workspace or workflow is ever counted", async () => {
  const mine = await publish([[mail("a")], ["order > a"]]);
  const other = await publish([[mail("a")], ["order > a"]]);
  const theirs = await publishReal(
    t.database(),
    await t.workspace(),
    [mail("a")],
    ["order > a"],
  );
  const runs = [{ at: at("10"), status: "failed", steps: { a: failedMail } }];
  await add(other, runs as PastRun[]);
  await add(theirs, runs as PastRun[]);
  for (const scope of [
    mine,
    { workspaceId: mine.workspaceId, workflowId: theirs.workflowId },
    { workspaceId: mine.workspaceId, workflowId: "not-an-id" },
  ]) {
    const days = { ...scope, ...DAYS };
    const shown = { show: "all", page: 1, pageSize: 5 } as const;
    const db = t.database();
    expect(await countRuns(db, days, "day")).toEqual([]);
    expect(
      await countSteps(db, days, {
        countBy: {},
        different: [{ stepId: "a", kept: "to", words: "people" }],
      }),
    ).toEqual({ steps: [], lines: [], different: [] });
    expect(await listReasons(db, days, { atMost: 5 })).toEqual([]);
    expect(
      await listRunGroups(db, days, { ...shown, runsPerGroup: 5, countBy: {} }),
    ).toEqual({ groups: [], page: 1, allGroups: 0, allRuns: 0 });
    if (scope !== mine) {
      expect(await readDashboardWorkflow(db, scope)).toBeNull();
      expect(await readDashboard(scope, {})).toBeNull();
    }
  }
});

test("runs that began together are one group, on every page and filter", async () => {
  const workflow = await publish([[mail("a")], ["order > a"]]);
  const together = (day: string, statuses: PastRun["status"][]) =>
    statuses.map((status): PastRun => ({ at: at(day), status }));
  const [split] = await add(workflow, [{ at: at("02") }]);
  await add(workflow, [
    ...together("03", ["succeeded", "failed", "succeeded"]),
    { at: at("04") },
    { at: at("05"), status: "failed" },
    ...together("06", ["succeeded", "succeeded"]),
    // These began in the same moment as those of another split.
    ...[split, workflow.workflowId].map((parentRunId) => ({
      at: at("07"),
      parentRunId,
    })),
  ]);
  const read = (show: RunsShown, page: number) =>
    listRunGroups(
      t.database(),
      { ...workflow, ...DAYS },
      { show, page, pageSize: 2, runsPerGroup: 2, countBy: {} },
    );
  const pages = async (show: RunsShown) => {
    const first = await read(show, 1);
    const sizes: number[] = [];
    for (let page = 1; page <= Math.ceil(first.allGroups / 2); page += 1) {
      const { groups } = await read(show, page);
      sizes.push(...groups.map(({ size }) => size));
    }
    return { sizes, all: first.allGroups, runs: first.allRuns };
  };
  expect(await pages("all")).toEqual({
    sizes: [1, 1, 2, 1, 1, 3, 1],
    all: 7,
    runs: 10,
  });
  // The runs beside a failed one stay in its group.
  expect(await pages("failed")).toEqual({ sizes: [1, 3], all: 2, runs: 2 });
  expect(await pages("worked")).toEqual({
    sizes: [1, 1, 2, 1, 3, 1],
    all: 6,
    runs: 8,
  });
  const { groups, page } = await read("failed", 99);
  expect(page).toBe(1);
  expect(groups[1]).toMatchObject({ worked: 2, failed: 1, open: 0 });
  // Only as many runs as asked for, in the order of their numbers.
  expect(groups[1]?.runs.map(({ name }) => name)).toEqual(["#2", "#3"]);
  expect(groups[1]?.runs.every(({ isGone }) => isGone)).toBe(true);
});

test("a run that goes on shows what it does now", async () => {
  const workflow = await publish([[mail("a")], ["order > a"]]);
  const [id = ""] = await add(workflow, [{ at: daysAgo(1), status: "queued" }]);
  await t.database().run.create({
    data: {
      ...workflow,
      id,
      triggerData: [],
      status: "waiting",
      startedAt: new Date(),
      activeMs: 2_500,
    },
  });
  const view = await show(workflow);
  expect(view).toMatchObject({ worked: 0, failed: 0, open: 1, isBusy: false });
  expect(view.groups[0]?.runs[0]).toMatchObject({
    name: "#1",
    status: "waiting",
    took: "In progress",
    ended: null,
    isGone: false,
  });
});

test("the page of a workflow with cases", async () => {
  const workflow = await publish(sorted);
  const run = (branch: string, more: Partial<PastRun> = {}): PastRun => ({
    at: daysAgo(2),
    ...more,
    steps: {
      order: { ms: null },
      city: { way: branch, ms: 10 },
      ...more.steps,
    },
  });
  await add(workflow, [
    run("c1", { steps: { delhi: { kept: { to: "asha@example.com" } } } }),
    run("c2", {
      at: daysAgo(3),
      status: "failed",
      steps: { mumbai: failedMail },
    }),
    run("c2", {
      at: daysAgo(4),
      status: "done_with_errors",
      steps: { mumbai: [{}, failedMail] },
    }),
  ]);
  const view = await show(workflow);
  expect(view).toMatchObject({ worked: 1, failed: 2, stepCount: 4 });
  expect(view.steps.map(({ name }) => name)).toEqual(["Order", "Step_city"]);
  expect(byName(view, "Step_city").branches).toMatchObject([
    { name: "Delhi", count: "1", failed: 0 },
    { name: "Mumbai", count: "2", failed: 2 },
    { count: "0", failed: 0, steps: [] },
  ]);
  expect(byName(view, "Step_mumbai")).toMatchObject({
    ran: "2",
    failed: 2,
    wentOn: false,
    result: "1 email sent",
  });
  expect(view.reasons).toEqual([
    {
      reason: "Gmail is down",
      step: "Step_mumbai",
      times: 2,
      wentOn: false,
      way: ["city.c2"],
      branch: "Mumbai",
    },
  ]);
  expect(view.results).toEqual([
    { stepId: "delhi", number: "2", words: "emails sent", isPeople: false },
    { stepId: "delhi", number: "1", words: "people reached", isPeople: true },
  ]);
  const wrong = view.groups.map(({ runs }) => runs[0]?.wrong);
  expect(wrong).toEqual([null, "at Step_mumbai", "1 of 2 emails sent"]);
  expect((await show(workflow, { show: "failed" })).allGroups).toBe(2);
  expect((await show(workflow, { period: "today" })).worked).toBe(0);
});

test("a case keeps its lines when it is renamed, and also when it is gone", async () => {
  const workflow = await publish(sorted);
  const { workspaceId, workflowId } = workflow;
  await add(workflow, [
    { at: daysAgo(2), steps: { city: { way: "c1" }, delhi: {} } },
    { at: daysAgo(2), steps: { city: { way: "c2" }, mumbai: {} } },
  ]);
  const draft = workflowDraft.parse({
    inputs: [],
    steps: [
      { id: "order", name: "Order", type: "webhook-trigger", settings: {} },
      {
        id: "city",
        name: "City",
        type: "switch",
        settings: { cases: [city("c1", "New Delhi")] },
      },
    ].map((step) => ({ ...step, version: 1 })),
    lines: [{ from: "order", to: "city", branch: null }],
  });
  const { id: activeVersionId } = await t.database().workflowVersion.create({
    data: {
      workspaceId,
      workflowId,
      number: 2,
      document: prepareVersion(draft, nodes),
    },
  });
  await t.database().workflow.update({
    where: { id: workflowId },
    data: { activeVersionId },
  });
  const view = await show(workflow);
  expect(
    byName(view, "City").branches.map(({ name, count }) => [name, count]),
  ).toEqual([
    ["New Delhi", "1"],
    [expect.any(String), "0"],
    ["Mumbai", "1"],
  ]);
  expect(view.goneSteps.map(({ name, ran }) => [name, ran]).sort()).toEqual([
    ["Step_delhi", "1"],
    ["Step_mumbai", "1"],
  ]);
});

test("a workflow that has never run, and one that nobody published", async () => {
  const workflow = await publish([[mail("a")], ["order > a"]]);
  const view = await show(workflow);
  expect(view.workflow).toMatchObject({ isPublished: true, lastRunAt: null });
  expect(view.steps.map(({ result }) => result)).toEqual(["—", "—"]);
  expect(view.time).toMatchObject({ average: "—", slowest: null });
  expect(view.bars).toHaveLength(30);
  expect(view.groups).toEqual([]);

  await t.database().workflow.update({
    where: { id: workflow.workflowId },
    data: { activeVersionId: null },
  });
  const draft = await show(workflow);
  expect(draft.workflow.isPublished).toBe(false);
  expect(draft.stepCount).toBe(2);
});
