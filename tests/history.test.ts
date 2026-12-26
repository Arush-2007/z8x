import {
  answerApproval,
  deleteWorkflow,
  discardKeptEvents,
  pauseWorkflow,
  planResume,
  resumeWorkflow,
  saveWorkflowVersion,
  stopRun,
  triggerStore,
} from "@z8x/adapters/postgres";
import { postgresHistoryStore } from "@z8x/adapters/postgres/history";
import type { HistoryStore, JsonObject } from "@z8x/core/contracts";
import { publishedWorkflow, WHOLE_STEP } from "@z8x/core/contracts";
import { startHistoryLoop } from "@z8x/core/history";
import { limits } from "@z8x/core/limits";
import { PermanentError } from "@z8x/core/node-format";
import { nodes } from "@z8x/nodes";
import { beforeEach, expect, onTestFinished, test, vi } from "vitest";
import { until } from "./engine/setup";
import { orders, post, publishReal, type Step } from "./real-workflow";
import { realTest } from "./waiting-setup";

const t = realTest();
beforeEach(async () => {
  await t.db().workflow.deleteMany();
});

const number = "@<order.body.number>@";

/** Starts a writer, and stops it after the test. */
function startWriter(change: Partial<HistoryStore> = {}, every = 20) {
  const loop = startHistoryLoop({
    adapters: {
      history: { ...postgresHistoryStore(t.db()), ...change },
      files: t.files,
    },
    nodes,
    every: { write: every, removeOld: 3_600_000 },
  });
  const stop = async () => {
    loop.stop();
    await loop.finished;
  };
  onTestFinished(stop);
  return stop;
}

/** Waits until nothing is due any more. */
const allWritten = () =>
  until(async () => {
    const [row] = await t.db().$queryRaw<{ due: number }[]>`
      SELECT count(*)::int AS due FROM runs
      WHERE status NOT IN ('kept', 'queued', 'running')
        AND history_status IS DISTINCT FROM status`;
    return row?.due === 0;
  });

/** One writer that writes all there is, and stops. */
async function writeAll() {
  const stop = startWriter();
  await allWritten();
  await stop();
}

const runLines = (where: object = {}) =>
  t.db().runLine.findMany({ where, orderBy: { number: "asc" } });
const linesOf = (runId: string, nodeId?: string) =>
  t.db().actionLine.findMany({
    where: { runId, nodeId },
    orderBy: [{ nodeId: "asc" }, { place: "asc" }],
  });

type Workflow = Awaited<ReturnType<typeof publishReal>>;
const publish = async (steps: Step[], lines: string[], isPrivate = false) =>
  publishReal(t.db(), await t.workspace(), steps, lines, { isPrivate });

/** A run that ended, without a worker. The rows are those of its steps. */
async function addRun(
  { startNode, ...workflow }: Workflow,
  run: object = {},
  steps: object[] = [],
): Promise<string> {
  const { id } = await t.db().run.create({
    data: {
      ...workflow,
      startNode,
      triggerData: orders(1) as never,
      status: "succeeded",
      startedAt: new Date(),
      finishedAt: new Date(),
      ...run,
    },
  });
  await t.db().runStep.createMany({
    data: steps.map((step) => ({
      workspaceId: workflow.workspaceId,
      runId: id,
      nodeId: "step",
      status: "succeeded" as const,
      finishedAt: new Date(),
      ...step,
    })),
  });
  return id;
}

test("a run gets one line, and each of its steps one for what it did", async () => {
  const workflow = await publish(
    [
      [
        "big",
        "condition",
        { value: number, operator: "greater_than", compareTo: "2" },
      ],
      [
        "call",
        "http-request",
        {
          method: "GET",
          url: `https://me:pass@shop.test/orders/${number}?key=secret#top`,
          goOnIfFailed: true,
        },
      ],
      ["after", "format-text", { text: "@<call.status>@" }],
      ["none", "condition", { value: number, operator: "is_empty" }],
      ["never", "format-text", { text: "Nobody comes here" }],
    ],
    [
      "order > big",
      "call:answered > after",
      "order > call",
      "order > none",
      "none:true > never",
    ],
  );
  t.work(({ url }) => {
    if (url.includes("/2")) return { status: 404, body: "No such order" };
    if (url.includes("/3")) throw new PermanentError("Not allowed");
    return undefined;
  });
  const id = await t.start(workflow, orders(3));
  await t.ended(id);
  await writeAll();

  const [line, ...others] = await runLines();
  const run = await t.run(id);
  expect(others).toEqual([]);
  expect(line).toMatchObject({
    runId: id,
    workspaceId: workflow.workspaceId,
    number: 1,
    version: 1,
    status: "succeeded",
    activeMs: run.activeMs,
    startedAt: run.startedAt,
    finishedAt: run.finishedAt,
  });
  expect(await linesOf(id, "order")).toMatchObject([
    { place: WHOLE_STEP, items: 3, arrived: null, finishedAt: run.createdAt },
  ]);
  // One line for each way, and what holds for the whole step only in the first.
  expect(await linesOf(id, "big")).toMatchObject([
    { place: 0, way: "false", items: 2, arrived: 3 },
    { place: 2, way: "true", items: 1, arrived: null },
  ]);
  const address = "https://shop.test/orders";
  expect(await linesOf(id, "call")).toMatchObject([
    {
      place: 0,
      status: "succeeded",
      way: "answered",
      error: null,
      kept: { status: 200, url: `${address}/1` },
    },
    {
      place: 1,
      status: "succeeded",
      way: "failed",
      error: "404: No such order",
      kept: { status: 404, url: `${address}/2` },
    },
    { place: 2, way: "failed", error: "Not allowed" },
  ]);
  expect(await linesOf(id, "after")).toMatchObject([
    { place: WHOLE_STEP, items: 1, arrived: 1, kept: null },
  ]);
  expect(await linesOf(id, "never")).toEqual([]);
});

test("what failed says why and with which values", async () => {
  const workflow = await publish(
    [
      [
        "call",
        "http-request",
        { method: "GET", url: `https://a.test/${number}?x=1` },
      ],
    ],
    ["order > call"],
  );
  t.work(({ url }) => (url.includes("/2") ? { status: 404 } : undefined));
  const some = await t.start(workflow, orders(2));
  const none = await t.start(workflow, orders(2).slice(1));
  await t.ended(some);
  await t.ended(none);
  await writeAll();
  const refused = {
    status: "failed",
    items: 0,
    error: expect.stringContaining("404"),
    kept: { url: "https://a.test/2" },
  };
  // The row of the whole step only repeats what its items say.
  expect(await linesOf(some, "call")).toMatchObject([
    { place: 0, status: "succeeded", error: null },
    { place: 1, ...refused },
  ]);
  expect(await linesOf(none, "call")).toMatchObject([{ place: 0, ...refused }]);
  expect(await runLines()).toMatchObject([
    { status: "done_with_errors" },
    { status: "failed" },
  ]);
});

test("every run of a split has its own lines, with values from before the split", async () => {
  const workflow = await publish(
    [
      ["note", "format-text", { text: `n${number}` }],
      ["split", "split-into-runs"],
      [
        "call",
        "http-request",
        {
          method: "GET",
          url: `https://a.test/@<note.text>@/${number}/@<split.number>@/@<inputs.shop>@`,
        },
      ],
      [
        "next",
        "http-request",
        { method: "GET", url: "https://b.test/@<call.status>@" },
      ],
    ],
    ["order > note", "note > split", "split > call", "call > next"],
  );
  t.work();
  const id = await t.start(workflow, orders(3));
  await until(
    async () =>
      (await t.db().run.count({ where: { status: "succeeded" } })) === 4,
  );
  await writeAll();

  const [parent, ...parts] = await runLines();
  expect(parent).toMatchObject({ runId: id, number: 1, parentRunId: null });
  expect(parts).toMatchObject(
    [0, 1, 2].map((splitItem) => ({
      number: splitItem + 2,
      parentRunId: id,
      splitItem,
    })),
  );
  expect((await linesOf(id)).map(({ nodeId }) => nodeId)).toEqual([
    "note",
    "order",
    "split",
  ]);
  for (const [at, { runId }] of parts.entries()) {
    const n = at + 1;
    expect(await linesOf(runId)).toMatchObject([
      { nodeId: "call", kept: { url: `https://a.test/n${n}/${n}/${n}/Pune` } },
      { nodeId: "next", kept: { url: "https://b.test/200" } },
    ]);
  }
});

test("a run that waits shows what it did so far, and the rest once it went on", async () => {
  const workflow = await publish(
    [
      ["ask", "approval", { question: "Fine?", text: "This", days: 2 }],
      post("yes"),
      post("no"),
      ["again", "approval", { question: "Sure?", text: "This", days: 2 }],
    ],
    ["order > ask", "ask:approved > yes", "ask:rejected > no", "yes > again"],
  );
  const { workspaceId } = workflow;
  startWriter();
  t.work();
  const id = await t.start(workflow, orders(1));
  const answer = async (nodeId: string) => {
    const asked = await until(async () => {
      const found = await t.db().approval.findFirst({
        where: { runId: id, nodeId, answer: null },
      });
      return found !== null;
    }).then(() =>
      t.db().approval.findFirstOrThrow({ where: { runId: id, nodeId } }),
    );
    await allWritten();
    return { workspaceId, approvalId: asked.id };
  };
  const first = await answer("ask");
  expect((await linesOf(id)).map(({ nodeId }) => nodeId)).toEqual(["order"]);
  expect(await runLines()).toMatchObject([{ status: "waiting" }]);

  await answerApproval(t.db(), first, { answer: "approved", texts: ["This"] });
  // It waits again, with the same status as before.
  const second = await answer("again");
  await until(async () => (await linesOf(id)).length === 3);
  expect(await linesOf(id, "ask")).toMatchObject([
    {
      way: "approved",
      waitedFor: "person",
      kept: { answer: "approved" },
      arrived: 1,
    },
  ]);
  await answerApproval(t.db(), second, { answer: "rejected" });
  await t.ended(id);
  await allWritten();
  expect((await linesOf(id)).map(({ nodeId }) => nodeId)).toEqual([
    "again",
    "ask",
    "order",
    "yes",
  ]);
  expect(await runLines()).toMatchObject([{ number: 1, status: "succeeded" }]);
});

test("runs are numbered in the order they came, also by two writers", async () => {
  const mine = await publish([], []);
  const theirs = await publish([], []);
  const at = (second: number) => new Date(Date.UTC(2026, 11, 1, 9, 0, second));
  const later = await addRun(mine, { createdAt: at(30) });
  const parent = await addRun(mine, { createdAt: at(1) });
  const parts = [];
  for (const splitItem of [2, 0, 1]) {
    parts[splitItem] = await addRun(mine, {
      createdAt: at(2),
      parentRunId: parent,
      splitItem,
    });
  }
  const other = await addRun(theirs, { createdAt: at(3) });
  await writeAll();
  const numbersOf = async ({ workflowId }: Workflow) =>
    (await runLines({ workflowId })).map((line) => [line.number, line.runId]);
  expect(await numbersOf(mine)).toEqual(
    [parent, ...parts, later].map((id, index) => [index + 1, id]),
  );
  expect(await numbersOf(theirs)).toEqual([[1, other]]);

  for (let writer = 0; writer < 3; writer += 1) startWriter({}, 1);
  const adding = Array.from({ length: 150 }, (_, index) =>
    addRun(index % 3 === 0 ? theirs : mine),
  );
  await Promise.all(adding);
  await allWritten();
  for (const [workflow, count] of [
    [mine, 105],
    [theirs, 51],
  ] as const) {
    expect((await numbersOf(workflow)).map(([number]) => number)).toEqual(
      Array.from({ length: count }, (_, index) => index + 1),
    );
  }
});

test("runs that nobody has taken yet have a number too", async () => {
  const workflow = await publish([], []);
  const waiting = { status: "queued", finishedAt: null, startedAt: null };
  const id = await addRun(workflow, waiting);
  startWriter();
  await until(async () => (await runLines()).length === 1);
  expect(await runLines()).toMatchObject([
    { runId: id, number: 1, status: "queued", finishedAt: null },
  ]);
  expect(await linesOf(id)).toEqual([]);
  // One in a long queue is not looked at again and again.
  await t.db().run.update({
    where: { id },
    data: { wakeAt: new Date(Date.now() - 60_000) },
  });
  await until(async () => (await t.run(id)).historyStatus === "queued");
  t.work();
  await t.ended(id);
  await allWritten();
  expect(await runLines()).toMatchObject([{ number: 1, status: "succeeded" }]);
  expect(await linesOf(id)).toHaveLength(1);
});

test("test runs and events that never ran have no line, and are deleted like others", async () => {
  const workflow = await publish([], []);
  const draft = await publish([], [], true);
  const tried = await addRun(draft);
  const event = {
    keptBecause: "paused",
    status: "kept",
    startedAt: null,
    finishedAt: null,
  };
  const kept = await addRun(workflow, event);
  const discarded = await addRun(workflow, event);
  await discardKeptEvents(t.db(), { ...workflow, runId: discarded });
  const started = await addRun(workflow, { keptBecause: "paused" });
  await writeAll();
  expect((await runLines()).map(({ runId }) => runId)).toEqual([started]);
  const marks = await Promise.all([tried, kept, discarded].map(t.run));
  expect(marks.map(({ historyStatus }) => historyStatus)).toEqual([
    "succeeded",
    null,
    "stopped",
  ]);
});

test("a writer that loses its connection at any moment leaves no gap and no double", async () => {
  const errors = vi.spyOn(console, "error").mockImplementation(() => {});
  const news = vi.spyOn(console, "log").mockImplementation(() => {});
  onTestFinished(() => {
    errors.mockRestore();
    news.mockRestore();
  });
  const workflow = await publish(
    [post("first"), ["check", "format-text", { text: "x" }], post("last")],
    ["order > first", "first > check", "check > last"],
  );
  await t.db().workflow.update({
    where: { id: workflow.workflowId },
    data: { runsAtOnce: 5 },
  });
  const store = postgresHistoryStore(t.db());
  const dying =
    <Args extends unknown[], Answer>(
      call: (...args: Args) => Promise<Answer>,
    ) =>
    async (...args: Args) => {
      if (Math.random() < 0.2) throw new Error("It died before");
      const answer = await call(...args);
      if (Math.random() < 0.2) throw new Error("It died after");
      return answer;
    };
  for (let writer = 0; writer < 2; writer += 1) {
    startWriter(
      {
        numberRuns: dying(store.numberRuns),
        dueRuns: dying(store.dueRuns),
        readRun: dying(store.readRun),
        readItems: dying(store.readItems),
        writeRun: dying(store.writeRun),
      },
      1,
    );
  }
  t.work();
  const ids: string[] = [];
  for (let at = 0; at < 60; at += 1) {
    ids.push(await t.start(workflow, orders(3)));
  }
  for (const id of ids) await t.ended(id);
  await allWritten();
  expect(errors).toHaveBeenCalled();
  expect((await runLines()).map((line) => line.number)).toEqual(
    ids.map((_, index) => index + 1),
  );
  for (const id of ids) {
    const lines = await linesOf(id);
    expect(lines.map(({ nodeId, place }) => `${nodeId} ${place}`)).toEqual([
      "check -1",
      "first 0",
      "first 1",
      "first 2",
      "last 0",
      "last 1",
      "last 2",
      "order -1",
    ]);
  }
});

test("a run that changes while it is read is written again, and not half", async () => {
  const workflow = await publish([post("call")], ["order > call"]);
  const sent = {
    nodeId: "call",
    itemIndex: 0,
    output: { kind: "full", items: [{ status: 200 }] },
    itemOrigins: [[["order", 0]]],
  };
  const paused = { status: "paused", finishedAt: null };
  const id = await addRun(workflow, paused, [sent]);
  const store = postgresHistoryStore(t.db());
  let tries = 0;
  startWriter({
    async writeRun(...args) {
      tries += 1;
      if (tries === 1) {
        await t.db().runStep.create({
          data: {
            ...sent,
            workspaceId: workflow.workspaceId,
            runId: id,
            itemIndex: 1,
            status: "succeeded",
            finishedAt: new Date(),
          },
        });
        // The status is the same again, as after a second pause.
        await t.db().run.update({ where: { id }, data: { activeMs: 5 } });
      }
      const isWritten = await store.writeRun(...args);
      expect(isWritten).toBe(tries > 1);
      return isWritten;
    },
  });
  await allWritten();
  expect(tries).toBe(2);
  expect(await linesOf(id, "call")).toHaveLength(2);
  expect(await runLines()).toMatchObject([{ activeMs: 5 }]);
});

test("a run that cannot be read holds up no other, and stays until it can", async () => {
  const errors = vi.spyOn(console, "error").mockImplementation(() => {});
  const news = vi.spyOn(console, "log").mockImplementation(() => {});
  onTestFinished(() => {
    errors.mockRestore();
    news.mockRestore();
  });
  const old = new Date(Date.now() - (limits.daysRunsAreKept + 1) * 86_400_000);
  const ended = { createdAt: old, finishedAt: old };
  const workflow = await publish([], []);
  const { workspaceId, workflowId, workflowVersionId } = workflow;
  const broken = await t.db().workflowVersion.create({
    data: { workspaceId, workflowId, number: 2, document: {} },
  });
  const unread = await addRun(workflow, {
    ...ended,
    workflowVersionId: broken.id,
  });
  const good = await addRun(workflow, ended);
  startWriter();
  await until(async () => (await t.run(good)).historyStatus !== null);
  expect((await t.run(unread)).historyStatus).toBeNull();
  // It says so at the end of the round, after the other run is written.
  await until(async () => errors.mock.calls.length > 0);
  expect(errors).toHaveBeenCalledTimes(1);

  const deletable = async () => {
    const found = await triggerStore(t.db()).oldRuns({
      after: null,
      atMost: 10,
    });
    return found.flatMap(({ family }) => family ?? []);
  };
  expect(await deletable()).toEqual([good]);
  await t.db().run.update({
    where: { id: unread },
    data: { workflowVersionId },
  });
  await allWritten();
  expect((await deletable()).toSorted()).toEqual([good, unread].toSorted());
});

test("lines stay when their run is deleted, and go with the workflow or after a year", async () => {
  const workflow = await publish([], []);
  const id = await addRun(workflow);
  const old = await addRun(workflow, {
    finishedAt: new Date(
      Date.now() - (limits.daysHistoryIsKept + 1) * 86_400_000,
    ),
  });
  await writeAll();
  await triggerStore(t.db()).deleteRuns([id, old]);
  expect(await t.db().run.count()).toBe(0);
  expect(await runLines()).toHaveLength(2);
  expect(await linesOf(id)).toHaveLength(1);

  await postgresHistoryStore(t.db()).removeOld();
  expect((await runLines()).map(({ runId }) => runId)).toEqual([id]);
  expect(await linesOf(old)).toEqual([]);

  // The next one goes on counting.
  await addRun(workflow);
  await writeAll();
  expect((await runLines()).map((line) => line.number).toSorted()).toHaveLength(
    2,
  );
  expect((await runLines()).at(-1)?.number).toBe(3);

  expect(await deleteWorkflow(t.db(), workflow)).toBe(true);
  expect(await runLines()).toEqual([]);
  expect(await t.db().actionLine.count()).toBe(0);
  expect(await t.db().runCount.count()).toBe(0);
});

test("deleting workflows while their history is written never fails", async () => {
  const errors = vi.spyOn(console, "error");
  onTestFinished(() => errors.mockRestore());
  for (let writer = 0; writer < 2; writer += 1) startWriter({}, 1);
  await Promise.all(
    Array.from({ length: 15 }, async (_, at) => {
      const workflow = await publish([], []);
      await Promise.all(Array.from({ length: 20 }, () => addRun(workflow)));
      await new Promise((resolve) => setTimeout(resolve, at * 3));
      expect(await deleteWorkflow(t.db(), workflow)).toBe(true);
    }),
  );
  await allWritten();
  expect(await runLines()).toEqual([]);
  // A run whose workflow goes at that moment is no reason to stop.
  for (const [said] of errors.mock.calls) {
    expect(said).toBe("Could not write the history of runs:");
  }
});

test("a step keeps the version that it ran with, also when the run was moved", async () => {
  const steps: Step[] = [
    post("first"),
    ["ask", "approval", { question: "Fine?", text: "This", days: 2 }],
    post("last"),
  ];
  const lines = ["order > first", "first > ask", "ask:approved > last"];
  const workflow = await publish(steps, lines);
  t.work();
  const id = await t.start(workflow, orders(1));
  await until(async () => (await t.run(id)).status === "waiting");
  // Nothing is written before the move, as if the writer had been away.
  await pauseWorkflow(t.db(), workflow);
  const { document } = await t.db().workflowVersion.findFirstOrThrow({
    where: { id: workflow.workflowVersionId },
  });
  await saveWorkflowVersion(t.db(), {
    ...workflow,
    document: publishedWorkflow.parse(document),
    isPrivate: false,
    nodes,
  });
  const plan = await planResume(t.db(), workflow);
  await resumeWorkflow(t.db(), workflow, {
    seen: plan?.seen ?? "",
    able: "continue",
    unable: "cancel",
    busy: "wait",
  });
  await writeAll();
  expect(await runLines()).toMatchObject([{ version: 2, status: "waiting" }]);
  await t.wakeNow(id);
  await t.ended(id);
  await writeAll();
  const versions = (await linesOf(id)).map(({ nodeId, version }) => [
    nodeId,
    version,
  ]);
  expect(versions).toEqual([
    ["ask", 2],
    ["first", 1],
    ["order", 1],
  ]);
});

test("a stopped run says what was in doubt", async () => {
  const workflow = await publish(
    [post("call"), ["pause", "wait", { mode: "for", amount: 1 }]],
    ["order > call", "order > pause"],
  );
  const error = { kind: "unknown", message: "Nobody knows" };
  const waiting = { status: "waiting", finishedAt: null };
  const id = await addRun(workflow, { status: "paused", finishedAt: null }, [
    { ...waiting, nodeId: "call", itemIndex: 0, error },
    { ...waiting, nodeId: "pause", waitedFor: "time" },
  ]);
  await writeAll();
  expect(await linesOf(id, "call")).toEqual([]);
  await stopRun(t.db(), { workspaceId: workflow.workspaceId, runId: id });
  await writeAll();
  const { finishedAt } = await t.run(id);
  expect(await linesOf(id, "call")).toMatchObject([
    { place: 0, status: "failed", error: "Nobody knows", finishedAt },
  ]);
  expect(await linesOf(id, "pause")).toEqual([]);
  expect(await runLines()).toMatchObject([{ status: "stopped" }]);
});

test("large results are read from their file, and long text is saved whole", async () => {
  const workflow = await publish(
    [
      ["read", "separate-items", { list: "@<order.body.list>@" }],
      [
        "call",
        "http-request",
        { method: "GET", url: "https://a.test/@<read.item.id>@" },
      ],
    ],
    ["order > read", "read > call"],
  );
  t.work();
  const list = Array.from({ length: 30 }, (_, at) => ({
    id: `${at}-${"long".repeat(500)}`,
    text: "x".repeat(20_000),
  }));
  const id = await t.start(workflow, [
    { body: { list }, headers: {}, query: {} },
  ]);
  await t.ended(id);
  expect((await t.step(id, "read")).output).toMatchObject({ kind: "file" });
  await writeAll();
  expect((await linesOf(id, "call")).map(({ kept }) => kept)).toEqual(
    list.map((entry) => ({ status: 200, url: `https://a.test/${entry.id}` })),
  );
});

test("a run of thousands of items is written in few trips, and quickly", async () => {
  const count = 4_000;
  const workflow = await publish(
    [
      post("first"),
      [
        "second",
        "http-request",
        { method: "GET", url: `https://a.test/@<first.status>@/${number}` },
      ],
    ],
    ["order > first", "first > second"],
  );
  const id = await addRun(
    workflow,
    { triggerData: orders(count) },
    ["first", "second"].flatMap((nodeId, before) =>
      Array.from({ length: count + 1 }, (_, at) => {
        const from = before === 0 ? "order" : "first";
        const origins = Array.from({ length: count }, (_, n) => [[from, n]]);
        return at === count
          ? { nodeId, itemOrigins: origins }
          : {
              nodeId,
              itemIndex: at,
              output: { kind: "full", items: [{ status: at }] },
              itemOrigins: origins.slice(at, at + 1),
            };
      }),
    ),
  );
  let trips = 0;
  const store = postgresHistoryStore(t.db());
  const before = process.cpuUsage();
  startWriter({
    readItems(...args) {
      trips += 1;
      return store.readItems(...args);
    },
  });
  await allWritten();
  // What it computed, not how long it took. On a busy computer that differs a lot.
  const { user, system } = process.cpuUsage(before);
  expect((user + system) / 1_000).toBeLessThan(4_000);
  expect(trips).toBe(1);
  const lines = await linesOf(id, "second");
  expect(lines).toHaveLength(count);
  expect(lines.at(-1)?.kept).toEqual({
    status: count - 1,
    url: `https://a.test/${count - 1}/${count}`,
  });
});

test("each node keeps what its line says", async () => {
  const mail = {
    to: [`@<order.body.mail>@`, "b@example.com"],
    subject: "Bill @<order.body.number>@",
    body: "Private",
  };
  const workflow = await publish(
    [
      ["mail", "gmail-send", mail, "google"],
      ["sum", "calculator", { formula: "a * 2", values: { a: number } }],
      ["code", "code", { code: "return 1", values: {} }],
    ],
    ["order > mail", "order > sum", "order > code"],
  );
  const full = (items: JsonObject[]) => ({ kind: "full", items });
  const origins = (count: number) =>
    Array.from({ length: count }, (_, at) => [["order", at]]);
  const filled = { ...mail, to: ["c@example.com", "d@example.com"] };
  const failed = {
    status: "failed",
    error: { kind: "permanent", message: "No" },
  };
  const triggerData = [1, 2, 3, 4].map((n) => ({
    body: { number: n, mail: `${n}@example.com` },
  }));
  const id = await addRun(workflow, { triggerData }, [
    {
      nodeId: "mail",
      itemIndex: 0,
      output: full([
        { to: "a@example.com", subject: "Bill 1", messageId: "m" },
      ]),
      itemOrigins: origins(1),
    },
    { nodeId: "mail", itemIndex: 1, ...failed, failedSettings: filled },
    // The worker died while it was sent. Then a person said that it arrived.
    {
      nodeId: "mail",
      itemIndex: 2,
      output: full([{ "answer-lost": true }]),
      itemOrigins: [[["order", 2]]],
    },
    { nodeId: "mail", itemIndex: 3, ...failed, finishedAt: null },
    {
      nodeId: "sum",
      output: full([
        { formula: "1 * 2", result: 2 },
        { formula: "2 * 2", result: 4 },
      ]),
      itemOrigins: origins(2),
      error: { kind: "permanent", message: "2 of 4 items failed" },
    },
    {
      nodeId: "code",
      output: full([
        { result: 1, logs: ["one", "two"] },
        { result: 1, logs: ["three"] },
      ]),
      itemOrigins: origins(2),
    },
  ]);
  await writeAll();
  expect((await linesOf(id, "mail")).map(({ kept }) => kept)).toEqual([
    { to: "a@example.com", subject: "Bill 1" },
    {
      to: "c@example.com, d@example.com",
      subject: "Bill @<order.body.number>@",
    },
    { to: "3@example.com, b@example.com", subject: "Bill 3" },
    { to: "4@example.com, b@example.com", subject: "Bill 4" },
  ]);
  expect(await linesOf(id, "sum")).toMatchObject([
    {
      status: "succeeded",
      items: 2,
      arrived: 4,
      error: "2 of 4 items failed",
      kept: { formula: "1 * 2", result: { least: 2, most: 4, sum: 6 } },
    },
  ]);
  expect(await linesOf(id, "code")).toMatchObject([{ kept: { logs: 3 } }]);
});

test("nothing of another workspace is read or written", async () => {
  const mine = await publish([post("call")], ["order > call"]);
  const theirs = await publish([], []);
  const id = await addRun(mine, {}, [{ nodeId: "call", itemIndex: 0 }]);
  const store = postgresHistoryStore(t.db());
  await store.numberRuns(10);
  const due = {
    runId: id,
    workspaceId: theirs.workspaceId,
    workflowVersionId: mine.workflowVersionId,
  };
  expect(await store.readRun(due, { withWorkflow: true })).toBeNull();
  const wanted = {
    runId: id,
    stepId: "order",
    itemIndex: WHOLE_STEP,
    from: "start",
    fields: [""],
  } as const;
  const wants = [{ ...wanted, fields: [""] }];
  expect(await store.readItems(theirs.workspaceId, wants)).toEqual([[]]);
  expect(await store.readItems(mine.workspaceId, wants)).toEqual([orders(1)]);
  const run = await store.readRun(
    { ...due, workspaceId: mine.workspaceId },
    { withWorkflow: false },
  );
  expect(
    await store.writeRun(due, run?.seen ?? "", { lines: [], name: "Theirs" }),
  ).toBe(false);
  expect((await t.run(id)).historyStatus).toBeNull();
});
