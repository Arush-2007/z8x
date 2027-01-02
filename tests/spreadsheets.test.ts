import {
  askSpreadsheet,
  readMonths,
  readSpreadsheet,
  readSpreadsheetPart,
  readWorkflowsOfMonth,
} from "@z8x/adapters/postgres";
import { postgresHistoryStore } from "@z8x/adapters/postgres/history";
import { postgresSpreadsheetStore } from "@z8x/adapters/postgres/spreadsheets";
import type { JsonObject, SpreadsheetStore } from "@z8x/core/contracts";
import { readMoment } from "@z8x/core/dates";
import { startHistoryLoop } from "@z8x/core/history";
import { startSpreadsheetLoop } from "@z8x/core/spreadsheets";
import { nodes } from "@z8x/nodes";
import { beforeEach, expect, onTestFinished, test, vi } from "vitest";
import { until } from "./engine/setup";
import { addPastRuns, type PastRun } from "./past-runs";
import { readWorkbook } from "./read-workbook";
import {
  numberIn,
  orders,
  post,
  publishAgain,
  publishReal,
  type Step,
} from "./real-workflow";
import { realTest } from "./waiting-setup";

const t = realTest();
beforeEach(async () => {
  await t.db().workflow.deleteMany();
});

const publish = async (steps: Step[], lines: string[]) =>
  publishReal(t.db(), await t.workspace(), steps, lines);
type Workflow = { workspaceId: string; workflowId: string };

const store = () => postgresSpreadsheetStore(t.db());
const zone = "Asia/Kolkata";
const [thisMonth = "", monthBefore = ""] = (() => {
  const today = new Date().toLocaleDateString("en-CA", { timeZone: zone });
  const before = new Date(`${today.slice(0, 7)}-01T00:00:00Z`);
  before.setUTCDate(0);
  return [today.slice(0, 7), before.toISOString().slice(0, 7)];
})();
/** A moment on the clocks of the workspace, such as `2026-11-30 23:59`. */
const at = (time: string, timeZone = zone) =>
  readMoment(time, timeZone)?.toISOString() ?? "";

function startMaker(change: Partial<SpreadsheetStore> = {}) {
  const loop = startSpreadsheetLoop({
    adapters: { spreadsheets: { ...store(), ...change }, files: t.files },
    nodes,
    every: { make: 20, removeOld: 3_600_000 },
  });
  const stop = async () => {
    loop.stop();
    await loop.finished;
  };
  onTestFinished(stop);
  return stop;
}

async function ask(workflow: Workflow, month = thisMonth) {
  const id = await askSpreadsheet(t.db(), workflow, month);
  if (!id) throw new Error("The month was refused");
  return id;
}

const read = (workflow: Workflow, id: string) =>
  readSpreadsheet(t.db(), workflow.workspaceId, id);
const isOver = (workflow: Workflow, id: string) =>
  until(async () => (await read(workflow, id))?.state !== "waiting");

/** Asks for the file, waits for it and opens it. */
async function open(workflow: Workflow, month = thisMonth) {
  const id = await ask(workflow, month);
  await isOver(workflow, id);
  expect(await read(workflow, id)).toMatchObject({ state: "made", month });
  const parts: Uint8Array[] = [];
  for (let place = 0; ; place += 1) {
    const part = await readSpreadsheetPart(
      t.db(),
      workflow.workspaceId,
      id,
      place,
    );
    if (!part) break;
    parts.push(part);
  }
  return readWorkbook(Buffer.concat(parts));
}

/** Runs the engine and writes the history, until every run has ended. */
async function runAll(workflow: Awaited<ReturnType<typeof publish>>, n = 1) {
  const loop = startHistoryLoop({
    adapters: { history: postgresHistoryStore(t.db()), files: t.files },
    nodes,
    every: { write: 20, removeOld: 3_600_000 },
  });
  const id = await t.start(workflow, orders(n));
  await until(async () => {
    const runs = await t.db().run.findMany();
    return runs.every(
      ({ finishedAt, historyStatus, status }) =>
        finishedAt !== null && historyStatus === status,
    );
  });
  loop.stop();
  await loop.finished;
  return id;
}

/** Without the second column, which is a time. */
const withoutTime = (rows: unknown[][] = []) =>
  rows.map(([run, , ...others]) => [run, ...others]);

test("a tab lists the runs, and each step has one with what it gave", async () => {
  const workflow = await publish(
    [
      ["big", "condition", BIG],
      [
        "trim",
        "format-text",
        { text: "@<order.body.number>@", change: "trim" },
      ],
      post("call"),
    ],
    ["order > big", "big:true > trim", "big:true > call"],
  );
  t.work((request) =>
    numberIn(request) === 3 ? { status: 404 } : { body: { ok: true } },
  );
  await runAll(workflow, 3);
  startMaker();
  const tabs = await open(workflow);
  expect(tabs.map(({ name }) => name)).toEqual(
    // The order of the steps, in which the last two are equal.
    ["Runs", "Order", "Step_big", "Step_trim", "Step_call"],
  );
  const [runs, order, big, trim, call] = tabs.map(({ rows }) => rows);
  expect(runs?.[0]).toEqual([
    ...["Run", "Result", "Started", "Ended", "Run time (seconds)"],
    ...["Waiting (seconds)", "What went wrong"],
  ]);
  expect(runs).toHaveLength(2);
  expect(runs?.[1]?.slice(0, 2)).toEqual(["#1", "Done with errors"]);
  expect(runs?.[1]?.[6]).toMatch(/^Step_call: .*404/);

  expect(withoutTime(order)).toEqual([
    ["Run", "Result", "number"],
    ["#1", "Succeeded", 1],
    ["#1", "Succeeded", 2],
    ["#1", "Succeeded", 3],
  ]);
  expect(withoutTime(big)).toEqual([
    // The node has a field of its own that is called “Result”.
    ["Run", "Result", "Path", "Result 2"],
    ["#1", "Succeeded", "False", false],
    ["#1", "Succeeded", "True", true],
    ["#1", "Succeeded", "True", true],
  ]);
  expect(withoutTime(trim).map((row) => row[2])).toEqual(["Text", "2", "3"]);
  // Something was sent for each item, so each one says how it went.
  expect(withoutTime(call).map((row) => row[1])).toEqual([
    ...["Result", "Succeeded", "Failed"],
  ]);
  expect(call?.[0]?.at(-1)).toBe("What went wrong");
  expect(call?.[1]?.at(-1)).toBeNull();
  expect(call?.[2]?.at(-1)).toMatch(/404/);
  // The time is a date for Excel, on the clocks of the workspace.
  const days = Date.now() / 86_400_000 + 25_569 + 5.5 / 24;
  expect(Math.abs(Number(order?.[1]?.[1]) - days)).toBeLessThan(0.01);
});

const TRIM: Step = [
  "trim",
  "format-text",
  { text: "@<order.body.number>@", change: "trim" },
];
const BIG = {
  value: "@<order.body.number>@",
  operator: "greater_than",
  compareTo: "1",
};

test("of a step that nothing uses there is a sample, and the file says so", async () => {
  const workflow = await publish(
    [
      [
        "trim",
        "format-text",
        { text: "@<order.body.number>@", change: "trim" },
      ],
      ["next", "format-text", { text: "@<trim.text>@", change: "trim" }],
    ],
    ["order > trim", "trim > next"],
  );
  t.work();
  await runAll(workflow, 35);
  startMaker();
  const tabs = await open(workflow);
  const rowsOf = (name: string) =>
    tabs.find((tab) => tab.name === name)?.rows ?? [];
  expect(rowsOf("Step_trim")).toHaveLength(36);
  expect(rowsOf("Step_trim")[0]).not.toContain("Note");
  const next = rowsOf("Step_next");
  expect(next).toHaveLength(21);
  expect(next[0]?.at(-1)).toBe("Note");
  expect(next[19]?.at(-1)).toBeNull();
  expect(next[20]?.at(-1)).toMatch(/^Only the first 20 of 35 were kept/);
});

test("large outputs are read from their files", async () => {
  const workflow = await publish(
    [
      ["trim", "format-text", { text: "@<order.body.text>@", change: "trim" }],
      ["next", "format-text", { text: "@<trim.text>@", change: "trim" }],
    ],
    ["order > trim", "trim > next"],
  );
  t.work();
  const texts = Array.from({ length: 20 }, (_, n) => `${n}`.repeat(16_000));
  const id = await t.start(
    workflow,
    texts.map((text) => ({ body: { text } })),
  );
  await t.ended(id);
  expect((await t.step(id, "trim")).output).toMatchObject({ kind: "file" });
  await runAll(workflow);
  startMaker();
  const tabs = await open(workflow);
  const rows = tabs.find(({ name }) => name === "Step_trim")?.rows ?? [];
  const found = rows.slice(1, 21).map((row) => row[3]);
  // Not the texts themselves, which would fill the screen.
  expect(found.map((text, n) => text === texts[n])).toEqual(
    texts.map(() => true),
  );
});

const gave = (...items: JsonObject[]) => ({ order: { ms: null, gave: items } });

test("a run is in the month in which it ended, on the clocks of its workspace", async () => {
  const workflow = await publish([], []);
  const run = (name: string, time: string): PastRun => ({
    at: at(time),
    activeMs: 0,
    name,
    steps: gave({ body: { name } }),
  });
  await addPastRuns(t.db(), workflow, [
    run("first of before", `${monthBefore}-01 00:00`),
    run("last of before", at(`${thisMonth}-01 00:00`)),
    run("first of this", `${thisMonth}-01 00:00`),
    { at: at(`${thisMonth}-01 00:00`), status: "waiting", name: "open" },
  ]);
  // One second earlier than the first one of this month.
  await t.db().runLine.updateMany({
    where: { name: "last of before" },
    data: {
      finishedAt: new Date(Date.parse(at(`${thisMonth}-01 00:00`)) - 1_000),
    },
  });
  startMaker();
  const names = async (month: string) =>
    (await open(workflow, month)).map(({ rows }) =>
      rows.slice(1).map(([name]) => name),
    );
  const before = ["first of before", "last of before"];
  expect(await names(monthBefore)).toEqual([before, before]);
  expect(await names(thisMonth)).toEqual([
    ["first of this"],
    ["first of this"],
  ]);
  expect(await readMonths(t.db(), workflow)).toEqual([
    { month: thisMonth, runs: 1 },
    { month: monthBefore, runs: 2 },
  ]);

  // In New York, none of this month's runs has ended in it.
  await t.db().workspace.update({
    where: { id: workflow.workspaceId },
    data: { timeZone: "America/New_York" },
  });
  expect((await readMonths(t.db(), workflow)).at(-1)?.runs).toBe(2);
});

test("many runs are read page by page, also when most did not reach a step", async () => {
  const workflow = await publish([TRIM], ["order > trim"]);
  await addPastRuns(
    t.db(),
    workflow,
    Array.from({ length: 1_250 }, (_, n) => ({
      at: at(`${monthBefore}-10 10:00`),
      steps: {
        ...gave({ body: { n } }),
        ...((n === 3 || n > 1_240) && {
          trim: { gave: [{ text: `a${n}` }, { text: `b${n}` }] },
        }),
      },
    })),
  );
  startMaker();
  const [runs, order, trim] = await open(workflow, monthBefore);
  expect(runs?.rows.slice(1).map(([name]) => name)).toEqual(
    Array.from({ length: 1_250 }, (_, n) => `#${n + 1}`),
  );
  expect(order?.rows.slice(1).map((row) => row[3])).toEqual(
    Array.from({ length: 1_250 }, (_, n) => n),
  );
  expect(trim?.rows.slice(1).map((row) => row[3])).toEqual(
    [3, ...Array.from({ length: 9 }, (_, n) => 1_241 + n)].flatMap((n) => [
      `a${n}`,
      `b${n}`,
    ]),
  );
});

test("runs of a split have what they did, and what started them is there once", async () => {
  const workflow = await publish(
    [["split", "split-into-runs"], post("call")],
    ["order > split", "split > call"],
  );
  t.work(() => ({ body: { ok: true } }));
  await runAll(workflow, 3);
  startMaker();
  const tabs = await open(workflow);
  const counts = tabs.map(({ name, rows }) => [name, rows.length - 1]);
  expect(counts).toEqual([
    ["Runs", 4],
    ["Order", 3],
    ["Step_split", 3],
    ["Step_call", 3],
  ]);
});

test("records become columns, and steps of older versions keep their tabs", async () => {
  const workflow = await publish(
    [["old", "format-text", TRIM[2]]],
    ["order > old"],
  );
  const steps = (more: PastRun["steps"]) => ({
    ...gave({
      ...{ body: { any: [1, 2], a: "c" }, query: {} },
      headers: { a: "b", Run: "own" },
    }),
    ...more,
  });
  await addPastRuns(t.db(), workflow, [
    {
      at: at(`${monthBefore}-02 10:00`),
      steps: steps({ old: { gave: [{ text: "x" }] } }),
    },
  ]);
  const seen = {
    spreadsheet: "S",
    tab: "T",
    columns: ["Name", "City"],
    connectionId: "a-login",
  };
  await publishAgain(
    t.db(),
    workflow,
    [
      ["order", "webhook-trigger", {}, "Order"],
      [
        "rows",
        "google-sheets",
        {
          action: "find",
          rows: "every",
          spreadsheetId: "1AbCdEfGhIjKlMnOpQrStUvWxYz0123456789-_AbCdE",
          sheetId: "0",
          seen,
        },
        "All_rows",
      ],
    ],
    ["order > rows"],
  );
  await addPastRuns(t.db(), workflow, [
    {
      at: at(`${monthBefore}-03 10:00`),
      version: 2,
      steps: steps({
        rows: {
          gave: [
            { rowNumber: 2, row: { City: "Pune", Name: "Asha", New: true } },
            {
              rowNumber: 3,
              row: { City: null, Name: "Ravi", tags: ["a", { b: 1 }] },
            },
          ],
        },
      }),
    },
  ]);
  startMaker();
  const tabs = await open(workflow, monthBefore);
  expect(tabs.map(({ name }) => name)).toEqual([
    "Runs",
    "Order",
    "All_rows",
    "Step_old",
  ]);
  const [title, ...rows] = withoutTime(tabs[2]?.rows);
  const found = rows.map((row) =>
    Object.fromEntries(row.map((cell, index) => [title?.[index], cell])),
  );
  expect(found).toMatchObject([
    { Run: "#2", Name: "Asha", City: "Pune", New: true, tags: null },
    { Run: "#2", Name: "Ravi", City: null, New: null, tags: '["a",{"b":1}]' },
  ]);
  const names = title?.map(String) ?? [];
  expect(names.indexOf("Name")).toBeLessThan(names.indexOf("City"));
  const [titles = [], values = []] = withoutTime(tabs[1]?.rows);
  expect(
    Object.fromEntries(titles.map((name, index) => [name, values[index]])),
  ).toEqual({
    ...{ Run: "#1", Result: "Succeeded", any: "1, 2", a: "c" },
    ...{ "Request headers: a": "b", "Request headers: Run": "own" },
  });
});

test("the answers to a form stand below its questions, and no id is there", async () => {
  const workflow = await publish([], []);
  const form = { formId: "1FoRmFoRmFoRmFoRmFoRmFoRmFoRmFoRm" };
  await publishAgain(
    t.db(),
    workflow,
    [["order", "google-form", form, "Answers"]],
    [],
  );
  const answer = (name: string, cars: string[], titles: string[]) => ({
    ...{ ...form, formTitle: "Test drive", responseId: name },
    ...{ timestamp: "", respondentEmail: "" },
    answers: { "1a": name, "3c": cars },
    questions: [
      { id: "3c", title: titles[0] ?? "" },
      { id: "1a", title: titles[1] ?? "" },
    ],
  });
  const run = (day: number, given: JsonObject): PastRun => ({
    ...{ at: at(`${monthBefore}-0${day} 10:00`), version: 2 },
    steps: gave(given),
  });
  await addPastRuns(t.db(), workflow, [
    run(2, answer("Asha", ["Swift"], ["Cars", "Name"])),
    run(3, answer("Ravi", [], ["Cars", "Name"])),
  ]);
  startMaker();
  const [, tab] = await open(workflow, monthBefore);
  const [titles = [], first = [], second = []] = withoutTime(tab?.rows);
  expect(tab?.name).toBe("Answers");
  const read = (row: unknown[]) =>
    Object.fromEntries(titles.map((title, index) => [title, row[index]]));
  expect(read(first)).toMatchObject({ Name: "Asha", Cars: "Swift" });
  expect(read(second)).toMatchObject({ Name: "Ravi" });
  expect(titles.indexOf("Cars")).toBeLessThan(titles.indexOf("Name"));
  expect(titles).not.toContain("1a");
  expect(titles).not.toContain("Questions");
});

test("no workspace reaches the files, months and workflows of another", async () => {
  const mine = await publish([], []);
  const theirs = await publish([], []);
  const run = { at: at(`${monthBefore}-02 10:00`), steps: gave({ body: {} }) };
  await addPastRuns(t.db(), mine, [run]);
  await addPastRuns(t.db(), theirs, [run, run]);
  startMaker();
  const id = await ask(theirs, monthBefore);
  await isOver(theirs, id);
  const mixed = { ...theirs, workspaceId: mine.workspaceId };
  expect(await askSpreadsheet(t.db(), mixed, monthBefore)).toBeNull();
  expect(await readMonths(t.db(), mixed)).toEqual([]);
  expect(await readSpreadsheet(t.db(), mine.workspaceId, id)).toBeNull();
  expect(await readSpreadsheetPart(t.db(), mine.workspaceId, id, 0)).toBeNull();
  expect(
    await readSpreadsheetPart(t.db(), theirs.workspaceId, id, 0),
  ).not.toBeNull();
  expect(
    await readWorkflowsOfMonth(t.db(), mine.workspaceId, monthBefore),
  ).toEqual([{ workflowId: mine.workflowId, name: "Bills", runs: 1 }]);
});

test("only the two months whose runs are kept can be asked for", async () => {
  const workflow = await publish([], []);
  for (const month of ["2020-01", "2099-01", "x", "", `${thisMonth}-01`]) {
    expect(await askSpreadsheet(t.db(), workflow, month)).toBeNull();
    expect(
      await readWorkflowsOfMonth(t.db(), workflow.workspaceId, month),
    ).toBeNull();
  }
  expect(
    await askSpreadsheet(t.db(), { ...workflow, workflowId: "x" }, thisMonth),
  ).toBeNull();
});

test("whoever asks again at once gets the same file, and later a new one", async () => {
  const workflow = await publish([], []);
  const first = await ask(workflow);
  expect(await ask(workflow)).toBe(first);
  startMaker();
  await isOver(workflow, first);
  expect(await ask(workflow)).toBe(first);
  await t.db().$executeRaw`
    UPDATE spreadsheets SET made_at = now() - interval '2 minutes'`;
  const second = await ask(workflow);
  expect(second).not.toBe(first);
  // Somebody may still be downloading the first one.
  expect(await read(workflow, first)).not.toBeNull();
  await isOver(workflow, second);
  await t.db().$executeRaw`
    UPDATE spreadsheets SET made_at = now() - interval '11 minutes'`;
  await ask(workflow);
  expect(await read(workflow, first)).toBeNull();
});

test("when a worker dies, another one starts the file anew", async () => {
  const workflow = await publish([], []);
  await addPastRuns(t.db(), workflow, [
    { at: at(`${monthBefore}-02 10:00`), steps: gave({ body: { a: 1 } }) },
  ]);
  const id = await ask(workflow, monthBefore);
  const dead = await store().claim({ claimForMs: 0 });
  if (!dead) throw new Error("Nothing to claim");
  const data = new Uint8Array([1, 2, 3]);
  expect(await store().savePart(dead, { place: 0, data })).toBe(true);
  expect(await store().savePart(dead, { place: 7, data })).toBe(true);

  startMaker();
  const tabs = await open(workflow, monthBefore);
  expect(tabs).toHaveLength(2);
  // It was only slow, and comes back.
  expect(await store().savePart(dead, { place: 8, data })).toBe(false);
  expect(await store().renew(dead, { claimForMs: 1_000 })).toBe(false);
  await store().giveUp(dead, "Too late");
  expect(await read(workflow, id)).toMatchObject({ state: "made" });
  expect(await t.db().spreadsheetPart.count()).toBe(1);
});

test("two workers never make the same file", async () => {
  const workflow = await publish([], []);
  await ask(workflow);
  const claims = await Promise.all(
    Array.from({ length: 4 }, () => store().claim({ claimForMs: 60_000 })),
  );
  expect(claims.filter((claim) => claim !== null)).toHaveLength(1);
});

test("a file that cannot be made is given up after three tries", async () => {
  const errors = vi.spyOn(console, "error").mockImplementation(() => {});
  onTestFinished(() => errors.mockRestore());
  const workflow = await publish([], []);
  const id = await ask(workflow);
  let tries = 0;
  startMaker({
    async readRuns() {
      tries += 1;
      throw new Error("The database is away");
    },
    // Without waiting for the next try.
    handBack: (asked) => store().handBack(asked, { afterMs: 0 }),
  });
  await isOver(workflow, id);
  expect(tries).toBe(3);
  expect(await read(workflow, id)).toMatchObject({
    state: "failed",
    problem: "It could not be made. Try again later.",
  });
  // The next click asks for another one.
  expect(await ask(workflow)).not.toBe(id);
});

test("a worker that stops hands the file to the next one at once", async () => {
  const workflow = await publish([TRIM], ["order > trim"]);
  await addPastRuns(t.db(), workflow, [
    { at: at(`${monthBefore}-02 10:00`), steps: gave({ body: { a: 1 } }) },
  ]);
  const id = await ask(workflow, monthBefore);
  let stop = async () => {};
  const isReading = Promise.withResolvers<void>();
  stop = startMaker({
    async readRows(...args) {
      isReading.resolve();
      await new Promise((resolve) => setTimeout(resolve, 100));
      return store().readRows(...args);
    },
  });
  await isReading.promise;
  await stop();
  expect(await read(workflow, id)).toMatchObject({ state: "waiting" });
  startMaker();
  await isOver(workflow, id);
  expect(await read(workflow, id)).toMatchObject({ state: "made" });
});

test("a file goes after a day", async () => {
  const workflow = await publish([], []);
  const id = await ask(workflow);
  await store().removeOld();
  expect(await read(workflow, id)).not.toBeNull();
  await t.db().$executeRaw`
    UPDATE spreadsheets SET created_at = now() - interval '25 hours'`;
  await store().removeOld();
  expect(await read(workflow, id)).toBeNull();
});
