import {
  listStepLines,
  listStepSetups,
  measureStep,
  readLastKept,
  readOpenedLines,
} from "@z8x/adapters/postgres";
import type { JsonObject } from "@z8x/core/contracts";
import { afterAll, beforeAll, beforeEach, expect, test } from "vitest";
import { readContent } from "../apps/web/dashboard/step/content";
import {
  readStepPage,
  type StepPageView,
} from "../apps/web/dashboard/step/view";
import { database } from "../apps/web/database";
import { engineTest } from "./engine/setup";
import { addPastRuns, type PastRun } from "./past-runs";
import { publishAgain, publishReal, type Step } from "./real-workflow";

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

type Workflow = { workspaceId: string; workflowId: string };
const publish = async (steps: Step[], lines: string[]) =>
  publishReal(t.database(), await t.workspace(), steps, lines);
const add = (workflow: Workflow, runs: PastRun[]) =>
  addPastRuns(t.database(), workflow, runs);
const daysAgo = (days: number, time = "08:00:00") =>
  `${new Date(Date.now() - days * 86_400_000).toISOString().slice(0, 10)}T${time}Z`;

async function show(
  workflow: Workflow,
  stepId: string,
  asked: Record<string, string> = {},
): Promise<StepPageView> {
  const view = await readStepPage(workflow, stepId, asked);
  if (!view) throw new Error(`There is no ${stepId}`);
  return view;
}
const textsOf = ({ lines }: StepPageView) => lines.map(({ said }) => said.text);
const numbersOf = ({ numbers }: StepPageView) =>
  numbers.map(({ number, words }) => `${number} ${words}`);

const MAIL: Step = [
  "mail",
  "gmail-send",
  { to: ["asha@example.com"], subject: "Hello", body: "Hello" },
  "a-login",
];
const to = (name: string, subject = "Hello") => ({
  kept: { to: `${name}@example.com`, subject },
});
const seen = {
  ...{ spreadsheet: "Shop orders", tab: "Orders", connectionId: "a-login" },
  columns: ["Order", "Status"],
};
const sheet = (columns: string[] = []): JsonObject => ({
  ...{ spreadsheetId: "1AbCdEfGhIjKlMnOpQrStUvWxYz", sheetId: "0" },
  ...{ columns, seen },
});

test("each email is a line, with a search and a filter on every page", async () => {
  const workflow = await publish([MAIL], ["order > mail"]);
  await add(workflow, [
    {
      at: daysAgo(3),
      steps: { mail: ["asha", "ravi", "asha"].map((name) => to(name)) },
    },
    {
      at: daysAgo(2),
      name: "Z-9",
      status: "failed",
      steps: {
        mail: [
          to("a_b"),
          { ...to("ravi"), error: "Gmail is down", ms: 5_000 },
          to("ravi"),
        ],
      },
    },
  ]);
  const all = await show(workflow, "mail");
  expect(all).toMatchObject({
    ...{ counted: { one: "email", many: "emails" }, worked: 5, failed: 1 },
    ...{ all: 6, allFailed: 1, page: 1, name: "Step_mail" },
    place: "Step 2 of 2",
  });
  expect(numbersOf(all).slice(0, 2)).toEqual(
    ["5 Emails sent", "3 People reached"].map((words) =>
      expect.stringMatching(new RegExp(words, "i")),
    ),
  );
  // The newest run first, and its emails in the order that they were sent.
  expect(all.lines.map(({ runName, said }) => [runName, said.text])).toEqual([
    ["Z-9", "a_b@example.com"],
    ["Z-9", "ravi@example.com"],
    ["Z-9", "ravi@example.com"],
    ["#1", "asha@example.com"],
  ]);
  const second = await show(workflow, "mail", { page: "2" });
  expect(second).toMatchObject({ page: 2, all: 6, allFailed: 1 });
  expect(textsOf(second)).toEqual(["ravi@example.com", "asha@example.com"]);
  // A page after the last.
  expect((await show(workflow, "mail", { page: "9" })).page).toBe(2);

  const ravi = await show(workflow, "mail", { q: "RAVI" });
  expect([ravi.all, ravi.allFailed, ravi.lines.length]).toEqual([3, 1, 3]);
  // The numbers above the lines do not follow the search.
  expect(ravi.worked).toBe(5);
  const failed = await show(workflow, "mail", { q: "ravi", show: "failed" });
  expect(failed.lines.map(({ said }) => said.look)).toEqual(["failed"]);
  expect(failed.lines[0]?.said.below).toBe("Gmail is down");
  // `_` and `%` are letters like any other.
  expect((await show(workflow, "mail", { q: "a_b" })).all).toBe(1);
  expect((await show(workflow, "mail", { q: "%" })).all).toBe(0);
});

test("a run is found by its name or its whole number", async () => {
  const toSheet: Step = [
    "add",
    "google-sheets",
    { action: "add", ...sheet(), values: { Order: "1" } },
    "a-login",
  ];
  const workflow = await publish([toSheet], ["order > add"]);
  await add(
    workflow,
    Array.from({ length: 12 }, (_, n) => ({
      at: daysAgo(20 - n),
      ...(n === 0 && { name: "Z-1" }),
      steps: { add: { kept: { rowNumber: n } } },
    })),
  );
  const found = async (q: string) =>
    (await show(workflow, "add", { q })).lines.map(({ said }) => said.text);
  expect(await found("#2")).toEqual(["#2 · Row 1 added to Orders"]);
  expect(await found("z-")).toEqual(["Z-1 · Row 0 added to Orders"]);
  // The run with a name is not known by its number any more.
  expect(await found("#1")).toEqual([]);
});

test("one look at a sheet is one line, and the runs are in it", async () => {
  const workflow = await publish([], []);
  await publishAgain(
    t.database(),
    workflow,
    [["order", "google-sheets-trigger", sheet(["Status"])]],
    [],
  );
  const row = (rowNumber: number, changedColumns: string[]): JsonObject => ({
    ...{ rowNumber, change: "changed", changedColumns },
    row: { Status: "Sent", Order: `Z-${rowNumber}` },
  });
  const run = (at: string, rowNumber: number, columns: string[]): PastRun => ({
    ...{ at, name: `Z-${rowNumber}`, version: 2 },
    steps: {
      order: {
        ms: null,
        kept: { rowNumber, change: "changed", changedColumns: columns },
        gave: [row(rowNumber, columns)],
      },
    },
  });
  await add(workflow, [
    run(daysAgo(2), 4, ["Status"]),
    run(daysAgo(1), 5, ["Status"]),
    run(daysAgo(1), 6, ["Order"]),
    run(daysAgo(1), 7, []),
  ]);
  const view = await show(workflow, "order");
  expect(view).toMatchObject({ all: 2, runs: 4, place: "Trigger" });
  expect(textsOf(view)).toEqual([
    "3 rows changed: Status, Order",
    "Z-4 · Row 4 changed in Orders: Status",
  ]);
  const [look] = view.lines;
  expect(look?.runs.map(({ name }) => name)).toEqual(["Z-5", "Z-6", "Z-7"]);
  expect(look?.opens?.button).toBe("View rows");
  const opened = await readContent(workflow, "order", look?.opens?.lines ?? []);
  if (opened?.kind !== "rows") throw new Error("There are no rows");
  expect(opened.columns).toEqual(["Order", "Status"]);
  expect(opened.rows.map(({ number }) => number)).toEqual(["5", "6", "7"]);
  expect(opened.rows[0]?.cells).toEqual([
    { value: "Z-5", isMarked: false },
    { value: "Sent", isMarked: true },
  ]);
  // A name finds the look that the run was in.
  const found = await show(workflow, "order", { q: "Z-6" });
  expect([found.all, found.runs]).toEqual([1, 1]);
});

test("the content is gone with its run, but the line stays", async () => {
  const ai: Step = ["ai", "ai", { model: "fast", prompt: "Hello" }, "a-login"];
  const workflow = await publish([ai], ["order > ai"]);
  const kept = { model: "fast" };
  const [there = "", gone = ""] = await add(workflow, [
    { at: daysAgo(1), steps: { ai: { kept, gave: [{ text: "Hello Asha" }] } } },
    { at: daysAgo(40), steps: { ai: { kept } } },
  ]);
  const open = (runId: string) =>
    readContent(workflow, "ai", [{ runId, place: 0 }]);
  expect(await open(there)).toEqual({ kind: "text", texts: ["Hello Asha"] });
  expect(await open(gone)).toEqual({
    kind: "gone",
    month: expect.stringMatching(/^\d{4}-\d\d$/),
  });
  const view = await show(workflow, "ai", { period: "6m" });
  expect(view.lines.map(({ runs }) => runs[0]?.isGone)).toEqual([false, true]);
  // Too large for a page. It is still in the run.
  const lines = [{ runId: there, place: 0 }];
  expect(
    await readOpenedLines(t.database(), workflow, "ai", {
      ...{ lines, mostBytes: 10 },
    }),
  ).toMatchObject([{ isTooLarge: true, output: null, isGone: false }]);
});

test("the settings of before can be seen, also of a step that is gone", async () => {
  const mail = (subject: string): JsonObject => ({
    ...{ to: ["asha@example.com"], subject, body: "Hello" },
  });
  const workflow = await publish([MAIL], ["order > mail"]);
  const again = (subject: string | null, name?: string) =>
    publishAgain(
      t.database(),
      workflow,
      [
        ["order", "webhook-trigger"],
        ...(subject === null
          ? []
          : ([["mail", "gmail-send", mail(subject), name]] as const).map(
              ([...step]) => step as [string, string, JsonObject, string],
            )),
      ],
      subject === null ? [] : ["order > mail"],
    );
  await again("Hello", "Renamed"); // Not another setup.
  await again("Good morning");
  await again(null);
  const setups = await listStepSetups(t.database(), workflow, "mail", {
    atMost: 9,
  });
  expect(setups.map(({ number, until }) => [number, until !== null])).toEqual([
    [3, true],
    [1, true],
  ]);
  const now = await show(workflow, "mail");
  expect(now.place).toBe("No longer in the workflow");
  const subject = ({ setup }: StepPageView) =>
    setup.settings.find(({ title }) => title === "Subject")?.value;
  expect(subject(now)).toBe("Good morning");
  expect(subject(await show(workflow, "mail", { setup: "1" }))).toBe("Hello");
  // One that never was gives the newest.
  expect(subject(await show(workflow, "mail", { setup: "2" }))).toBe(
    "Good morning",
  );
  expect(await readStepPage(workflow, "nothing", {})).toBeNull();
});

test("the branches of a step can be chosen, and a renamed one keeps its lines", async () => {
  const city = (id: string, name: string) => ({
    ...{ id, name, value: "@<order.body.city>@" },
    ...{ operator: "equals", compareTo: name },
  });
  const cases = [city("c1", "Delhi"), city("c2", "Mumbai")];
  const workflow = await publish(
    [["city", "switch", { cases }]],
    ["order > city"],
  );
  await add(workflow, [
    { at: daysAgo(3), steps: { city: { way: "c1" } } },
    { at: daysAgo(2), steps: { city: { way: "c2" } } },
    { at: daysAgo(1), steps: { city: { way: "otherwise" } } },
  ]);
  await publishAgain(
    t.database(),
    workflow,
    [
      ["order", "webhook-trigger"],
      ["city", "switch", { cases: [city("c1", "New Delhi")] }],
    ],
    ["order > city"],
  );
  const view = await show(workflow, "city");
  expect(view.ways.map(({ name, count }) => [name, count])).toEqual([
    ["New Delhi", "1"],
    ["Otherwise", "1"],
    ["Mumbai", "1"], // It is gone from the workflow.
  ]);
  expect(textsOf(view)).toEqual([
    "#3 went to Otherwise",
    "#2 went to Mumbai",
    "#1 went to New Delhi",
  ]);
  const one = await show(workflow, "city", { way: "c1" });
  expect(textsOf(one)).toEqual(["#1 went to New Delhi"]);
  expect(one.all).toBe(1);
});

test("a split counts the runs that it made, and how they ended", async () => {
  const workflow = await publish(
    [["split", "split-into-runs"]],
    ["order > split"],
  );
  const [parentRunId = ""] = await add(workflow, [
    { at: daysAgo(1), steps: { split: { items: 3 } } },
  ]);
  const child = { at: daysAgo(1), parentRunId, startNode: "split" };
  await add(workflow, [
    child,
    { ...child, status: "failed" },
    { ...child, status: "running" },
    { ...child, startNode: "other" },
  ]);
  const view = await show(workflow, "split");
  expect(textsOf(view)).toEqual(["#1 split into 3 runs, 1 worked"]);
  expect(numbersOf(view)[0]).toMatch(/^3 /);
  expect(view.numbers.slice(1, 3).map(({ number }) => number)).toEqual([
    "1",
    "1",
  ]);
});

test("a calculator says the smallest, average and largest result", async () => {
  const calc: Step = [
    "calc",
    "calculator",
    { formula: "a", values: { a: "1" } },
  ];
  const workflow = await publish([calc], ["order > calc"]);
  const results = (...all: number[]) => ({
    items: all.length,
    kept: {
      formula: "a",
      result: {
        ...{ least: Math.min(...all), most: Math.max(...all) },
        sum: all.reduce((sum, one) => sum + one, 0),
      },
    },
  });
  await add(workflow, [
    { at: daysAgo(2), steps: { calc: results(10, 20) } },
    { at: daysAgo(1), steps: { calc: results(60) } },
    { at: daysAgo(1), status: "failed", steps: { calc: { error: "No" } } },
  ]);
  const view = await show(workflow, "calc");
  expect(view.numbers.map(({ number }) => number)).toEqual([
    ...["3", "10", "30", "60"],
  ]);
  expect(view).toMatchObject({ worked: 2, failed: 1, all: 3 });
});

test("a step that never ran has a page too", async () => {
  const workflow = await publish([MAIL], ["order > mail"]);
  const view = await show(workflow, "mail");
  expect(view).toMatchObject({ worked: 0, failed: 0, all: 0, lines: [] });
  expect(view.setup.settings.length).toBeGreaterThan(0);
});

test("nobody reaches a step of another workspace", async () => {
  const mine = await publish([MAIL], ["order > mail"]);
  const theirs = await publish([MAIL], ["order > mail"]);
  expect(theirs.workspaceId).not.toBe(mine.workspaceId);
  const [runId = ""] = await add(theirs, [
    { at: daysAgo(1), steps: { mail: { ...to("ravi"), gave: [{ id: "1" }] } } },
  ]);
  const db = t.database();
  const stepId = "mail";
  const filter = { onlyFailed: false, way: null, search: null };
  const lines = [{ runId, place: 0 }];
  const days = { from: daysAgo(9).slice(0, 10), to: daysAgo(0).slice(0, 10) };
  const reach = async (scope: Workflow) => {
    const those = { ...scope, ...days, timeZone: "Asia/Kolkata" };
    const page = { stepId, filter, page: 1, pageSize: 4 };
    return {
      lines: (await listStepLines(db, those, page)).all,
      looks: (
        await listStepLines(db, those, {
          ...page,
          together: { atMost: 5, countBy: {} },
        })
      ).all,
      measured: (await measureStep(db, those, { stepId })).lines,
      setups: (await listStepSetups(db, scope, stepId, { atMost: 5 })).length,
      kept: await readLastKept(db, scope, { stepId, kept: "to" }),
      opened: (
        await readOpenedLines(db, scope, stepId, { lines, mostBytes: 1e6 })
      ).length,
    };
  };
  expect(await reach(theirs)).toEqual({
    ...{ lines: 1, looks: 1, measured: 1, setups: 1, opened: 1 },
    kept: "ravi@example.com",
  });
  const nothing = {
    ...{ lines: 0, looks: 0, measured: 0, setups: 0, opened: 0, kept: null },
  };
  const { workspaceId } = mine;
  const { workflowId } = theirs;
  expect(await reach({ workspaceId, workflowId })).toEqual(nothing);
  expect(await reach({ workspaceId, workflowId: "not-an-id" })).toEqual(
    nothing,
  );
  // Nor by asking for it at a workflow of one's own.
  expect((await reach(mine)).opened).toBe(0);
  expect(
    await readStepPage({ workspaceId, workflowId }, stepId, {}),
  ).toBeNull();
});
