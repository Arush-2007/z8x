import {
  answerApproval,
  cancelRuns,
  deleteWorkflow,
  pauseWorkflow,
  planResume,
  resumeWorkflow,
  runAgain,
  saveWorkflowVersion,
  stopRun,
} from "@z8x/adapters/postgres";
import type { JsonObject } from "@z8x/core/contracts";
import { publishedWorkflow } from "@z8x/core/contracts";
import { PermanentError } from "@z8x/core/node-format";
import { nodes } from "@z8x/nodes";
import { expect, test, vi } from "vitest";
import { pause, until } from "./engine/setup";
import { orders, publishReal, type Step } from "./real-workflow";
import { outside, realTest } from "./waiting-setup";

const t = realTest();

const send = (id: string, body: JsonObject): Step => [
  id,
  "http-request",
  { method: "POST", url: `https://${id}.test`, body },
];
const number = "@<order.body.number>@";
const split: Step = ["split", "split-into-runs"];

const parts = (parentRunId: string) =>
  t.db().run.findMany({
    where: { parentRunId },
    orderBy: { splitItem: "asc" },
  });
/** Waits until the run has ended, and all that splits made from it. */
async function allEnded(runId: string) {
  await t.ended(runId);
  for (const { id } of await parts(runId)) await allEnded(id);
}
const usedRuns = async (workspaceId: string) =>
  (await t.db().usage.findFirst({ where: { workspaceId } }))?.runs ?? 0;

test("200 items go on as 200 runs, and one that fails holds up nobody", async () => {
  const { sent, answer } = outside();
  const workspaceId = await t.workspace();
  const w = await publishReal(
    t.db(),
    workspaceId,
    [
      ["note", "format-text", { text: `Order ${number}` }],
      split,
      send("ship", {
        text: "@<note.text>@",
        of: "@<split.number>@/@<split.count>@",
        shop: "@<inputs.shop>@",
      }),
      ["after", "format-text", { text: `${number} @<ship.status>@` }],
      send("beside", { text: "all" }),
      ["all", "combine-items", { line: number }],
    ],
    [
      "order > note",
      "note > split",
      "split > ship",
      "ship > after",
      "order > all",
      "all > beside",
    ],
  );
  const runId = await t.start(w, orders(200));
  t.work(
    (request) => {
      if ((request.body as { text: string }).text === "Order 77") {
        throw new PermanentError("There is no such address");
      }
      return answer(request);
    },
    { settings: { lookEveryMs: 50 } },
  );
  await t.ended(runId);
  // The other path of the parent is done before the first of them starts.
  const made = await parts(runId);
  expect(sent[0]).toBe("beside | all");
  expect(made).toHaveLength(200);
  expect(made.every(({ depth }) => depth === 0)).toBe(true);
  await allEnded(runId);

  expect((await t.run(runId)).status).toBe("succeeded");
  const ended = await parts(runId);
  expect(ended.filter(({ status }) => status === "succeeded")).toHaveLength(
    199,
  );
  expect(ended[76]).toMatchObject({ status: "failed", splitItem: 76 });
  // One after another, in the order of the items, each with its own values.
  const expected = Array.from({ length: 200 }, (_, at) => at + 1)
    .filter((n) => n !== 77)
    .map((n) => `ship | ${n}/200 | Pune | Order ${n}`);
  expect(sent.slice(1)).toEqual(expected);
  const last = ended[199]?.id ?? "";
  expect((await t.step(last, "after")).output).toMatchObject({
    items: [{ text: "200 200" }],
  });
  // The start counts as one, which this test left out. 200 items count as two.
  expect(await usedRuns(workspaceId)).toBe(1);

  expect(
    await runAgain(t.db(), { workspaceId, runId: ended[76]?.id ?? "", nodes }),
  ).toEqual({ result: "part-of-a-split" });
}, 60_000);

test("the split of a test run counts as test runs", async () => {
  const workspaceId = await t.workspace();
  const w = await publishReal(
    t.db(),
    workspaceId,
    [split, ["note", "format-text", { text: number }]],
    ["order > split", "split > note"],
    { isPrivate: true },
  );
  const runId = await t.start(w, orders(250));
  t.work(undefined, { settings: { lookEveryMs: 50 } });
  await t.ended(runId);
  // Three for 250 items, without the one of the start.
  const usage = await t.db().usage.findFirst({ where: { workspaceId } });
  expect(usage).toMatchObject({ runs: 0, testRuns: 2 });
});

test("a split inside a split goes on with the values of its own items", async () => {
  const { sent, answer } = outside();
  const workspaceId = await t.workspace();
  const w = await publishReal(
    t.db(),
    workspaceId,
    [
      split,
      ["lines", "separate-items", { list: "@<order.body.lines>@" }],
      ["again", "split-into-runs"],
      send("ship", {
        order: number,
        line: "@<lines.item.name>@",
        of: "@<split.number>@.@<again.number>@",
      }),
    ],
    ["order > split", "split > lines", "lines > again", "again > ship"],
  );
  const linesOf = (name: string, count: number) =>
    Array.from({ length: count }, (_, at) => ({ name: `${name}${at}` }));
  const runId = await t.start(w, [
    { body: { number: 1, lines: linesOf("a", 2) } },
    { body: { number: 2, lines: [] } },
    { body: { number: 3, lines: linesOf("c", 101) } },
  ]);
  t.work(answer, { settings: { lookEveryMs: 50 } });
  await allEnded(runId);
  expect(sent).toHaveLength(103);
  expect(sent.slice(0, 3)).toEqual([
    "ship | a0 | 1.1 | 1",
    "ship | a1 | 1.2 | 1",
    "ship | c0 | 3.1 | 3",
  ]);
  expect(sent.at(-1)).toBe("ship | c100 | 3.101 | 3");
  // Nothing for the first split, one for the 2 items and two for the 101.
  expect(await usedRuns(workspaceId)).toBe(3);
}, 30_000);

test("a parent whose other items failed is done with errors", async () => {
  const w = await publishReal(
    t.db(),
    await t.workspace(),
    [
      ["list", "separate-items", { list: "@<order.body.list>@" }],
      split,
      ["after", "format-text", { text: "@<list.item>@" }],
    ],
    ["order > list", "list > split", "split > after"],
  );
  t.work();
  const mixed = await t.start(w, [
    { body: { list: "none" } },
    { body: { list: [7] } },
  ]);
  await allEnded(mixed);
  expect((await t.run(mixed)).status).toBe("done_with_errors");
  const [part, ...others] = await parts(mixed);
  expect(others).toEqual([]);
  expect((await t.step(part?.id ?? "", "after")).output).toMatchObject({
    items: [{ text: "7" }],
  });

  const nothing = await t.start(w, [{ body: { list: "none" } }]);
  await allEnded(nothing);
  expect((await t.run(nothing)).status).toBe("failed");
  expect(await parts(nothing)).toEqual([]);
});

/** Sends each order in a run of its own. */
const shipping = async (more: Step[] = [], lines: string[] = []) =>
  publishReal(
    t.db(),
    await t.workspace(),
    [split, send("ship", { n: number }), ...more],
    ["order > split", "split > ship", ...lines],
  );

test("a worker that dies when it ends the parent makes the runs once", async () => {
  vi.spyOn(console, "error").mockImplementation(() => {});
  const { sent, answer } = outside();
  for (const isSaved of [false, true]) {
    sent.length = 0;
    const runId = await t.start(await shipping(), orders(3));
    // It dies before the statement arrives, or before it hears the answer.
    const adapters = t.adapters(answer);
    const { finishRun } = adapters.runs;
    let hasDied = false;
    adapters.runs.finishRun = async (...args) => {
      if (isSaved) await finishRun(...args);
      hasDied = true;
      throw new Error("The worker has died");
    };
    const dying = t.worker({
      adapters,
      nodes,
      settings: { claimForMs: 300, saveEveryMs: 50, lookEveryMs: 60_000 },
    });
    await until(() => hasDied);
    dying.stop();
    await dying.finished;
    expect(await parts(runId)).toHaveLength(isSaved ? 3 : 0);

    t.work(answer, { settings: { lookEveryMs: 50 } });
    await allEnded(runId);
    await t.stopWorkers();
    expect(await parts(runId)).toHaveLength(3);
    expect(sent).toEqual(["ship | 1", "ship | 2", "ship | 3"]);
  }
});

test("a split that fails counts as one failure in a row, however many runs", async () => {
  t.work(
    () => {
      throw new PermanentError("The app is gone");
    },
    { settings: { lookEveryMs: 20 } },
  );
  const w = await shipping();
  const isPaused = async () =>
    (await t.db().workflow.findUniqueOrThrow({ where: { id: w.workflowId } }))
      .pausedAt !== null;
  await allEnded(await t.start(w, orders(30)));
  expect(await isPaused()).toBe(false);
  for (let round = 0; round < 8; round += 1) {
    await allEnded(await t.start(w, orders(2)));
  }
  expect(await isPaused()).toBe(false);
  await allEnded(await t.start(w, orders(1)));
  expect(await isPaused()).toBe(true);
}, 30_000);

test("stopping a run stops what was split from it, and nothing else", async () => {
  const { sent, answer } = outside();
  const w = await shipping(
    [["sleep", "wait", { amount: 1 }], send("late", { n: number })],
    ["ship > sleep", "sleep > late"],
  );
  const { workspaceId } = w;
  const [first, second] = [
    await t.start(w, orders(3)),
    await t.start(w, orders(2)),
  ];
  t.work(answer);
  await until(() => sent.length === 5);
  await t.settled(
    (await t.db().run.findMany({ where: { workspaceId } })).map(({ id }) => id),
  );

  const stranger = await t.workspace();
  expect(
    await stopRun(t.db(), { workspaceId: stranger, runId: first }),
  ).toBeNull();
  expect(await stopRun(t.db(), { workspaceId, runId: first })).toBe("stopped");
  expect((await parts(first)).map(({ status }) => status)).toEqual(
    Array(3).fill("stopped"),
  );
  // The parent itself had ended well.
  expect((await t.run(first)).status).toBe("succeeded");
  expect((await parts(second)).map(({ status }) => status)).toEqual(
    Array(2).fill("waiting"),
  );
  expect(await stopRun(t.db(), { workspaceId, runId: first })).toBe("over");
  expect(await cancelRuns(t.db(), w)).toEqual({ stopped: 2, stopping: 0 });
});

test("a run that is stopped while it splits leaves no runs behind", async () => {
  const { sent, answer } = outside();
  t.work(answer, { settings: { lookEveryMs: 5 } });
  const w = await shipping(
    [["sleep", "wait", { amount: 1 }]],
    ["ship > sleep"],
  );
  const ends = new Set<string>();
  for (let round = 0; round < 40; round += 1) {
    const runId = await t.start(w, orders(20));
    await pause(round);
    await stopRun(t.db(), { workspaceId: w.workspaceId, runId });
    await allEnded(runId);
    const statuses = (await parts(runId)).map(({ status }) => status);
    expect(new Set([...statuses, "stopped"])).toEqual(new Set(["stopped"]));
    ends.add(statuses.length === 0 ? "before" : "after");
  }
  expect([...ends].sort()).toEqual(["after", "before"]);
  sent.length = 0;
  await pause(200);
  expect(sent).toEqual([]);
}, 30_000);

test("a workflow can be deleted while one of its runs splits", async () => {
  t.work(() => undefined, { settings: { lookEveryMs: 5 } });
  vi.spyOn(console, "error").mockImplementation(() => {});
  for (let round = 0; round < 25; round += 1) {
    const w = await shipping(
      [["sleep", "wait", { amount: 1 }]],
      ["ship > sleep"],
    );
    await t.start(w, orders(20));
    await pause(round);
    expect(await deleteWorkflow(t.db(), w)).toBe(true);
  }
}, 30_000);

test("runs of a split wait and ask on their own", async () => {
  const { sent, answer } = outside();
  t.work(answer);
  const w = await publishReal(
    t.db(),
    await t.workspace(),
    [
      split,
      ["check", "approval", { text: `Offer ${number}` }],
      send("offer", { text: "@<check.text>@", n: number }),
    ],
    ["order > split", "split > check", "check:approved > offer"],
  );
  const runId = await t.start(w, orders(3));
  await until(
    async () =>
      (await t.db().approval.count({
        where: { workspaceId: w.workspaceId },
      })) === 3,
  );
  const [, second] = await parts(runId);
  const open = await t
    .db()
    .approval.findFirstOrThrow({ where: { runId: second?.id } });
  await answerApproval(
    t.db(),
    { workspaceId: w.workspaceId, approvalId: open.id },
    { answer: "approved", texts: ["Offer 2, cheaper"] },
  );
  await t.ended(second?.id ?? "");
  expect(sent).toEqual(["offer | 2 | Offer 2, cheaper"]);
});

/** Pauses the workflow and publishes it with other settings of some steps. */
async function publishChanged(
  w: Awaited<ReturnType<typeof shipping>>,
  change: (document: ReturnType<typeof publishedWorkflow.parse>) => void,
) {
  await pauseWorkflow(t.db(), w);
  const { document } = await t
    .db()
    .workflowVersion.findUniqueOrThrow({ where: { id: w.workflowVersionId } });
  const next = publishedWorkflow.parse(document);
  change(next);
  await saveWorkflowVersion(t.db(), {
    workspaceId: w.workspaceId,
    workflowId: w.workflowId,
    document: next,
    isPrivate: false,
    nodes,
  });
}

test("held runs of a split move to a newer version, unless what is behind them changed", async () => {
  const { sent, answer } = outside();
  const w = await shipping(
    [["sleep", "wait", { amount: 1 }], send("late", { n: number })],
    ["ship > sleep", "sleep > late"],
  );
  t.work(answer);
  const runId = await t.start(w, orders(2));
  await until(() => sent.length === 2);
  await t.settled((await parts(runId)).map(({ id }) => id));

  const nameOf = (id: string) => `Step_${id}`;
  await publishChanged(w, ({ steps }) => {
    for (const step of steps) {
      if (step.id === "late") step.settings.body = { n: `Late ${number}` };
      if (step.id === "ship") step.settings.body = { n: "too late" };
    }
  });
  const plan = await planResume(t.db(), w);
  expect(plan).toMatchObject({
    held: 2,
    older: 2,
    groups: [
      {
        runs: 2,
        canMove: true,
        toCome: [
          { name: nameOf("sleep"), isBegun: true },
          { name: nameOf("late"), isBegun: false },
        ],
        tooLate: [nameOf("ship")],
      },
    ],
  });
  await resumeWorkflow(t.db(), w, {
    seen: plan?.seen ?? "",
    able: "continue",
    unable: "cancel",
    busy: "wait",
  });
  for (const { id } of await parts(runId)) await t.wakeNow(id);
  await allEnded(runId);
  expect(sent.slice(2).sort()).toEqual(["late | Late 1", "late | Late 2"]);

  // Another split now stands where the runs were split.
  const old = await t.start(w, orders(1));
  await until(async () => (await parts(old))[0]?.status === "waiting");
  await publishChanged(w, ({ steps }) => {
    for (const step of steps) {
      if (step.id === "split") step.type = "format-text";
    }
  });
  const [held] = (await planResume(t.db(), w))?.groups ?? [];
  expect(held).toMatchObject({
    canMove: false,
    reason: expect.stringContaining(
      "Already past “Step_split”, which is another kind of step now",
    ),
  });
});

test("a split that led nowhere makes a run of every item once a newer version goes on after it", async () => {
  const { sent, answer } = outside();
  t.work(answer);
  const w = await publishReal(
    t.db(),
    await t.workspace(),
    [split, ["sleep", "wait", { amount: 1 }], send("ship", { n: number })],
    ["order > split", "order > sleep", "sleep > ship"],
  );
  const runId = await t.start(w, orders(50));
  await until(async () => (await t.run(runId)).status === "waiting");
  await publishChanged(w, ({ lines }) => {
    for (const line of lines) if (line.to === "ship") line.from = "split";
  });
  const plan = await planResume(t.db(), w);
  expect(plan?.groups).toMatchObject([{ runs: 1, canMove: true }]);
  await resumeWorkflow(t.db(), w, {
    seen: plan?.seen ?? "",
    able: "continue",
    unable: "cancel",
    busy: "wait",
  });
  await t.wakeNow(runId);
  await allEnded(runId);
  expect(await parts(runId)).toHaveLength(50);
  expect(new Set(sent).size).toBe(50);
});

test("a worker that dies too often in a run of a split blames the step, not the split", async () => {
  const w = await publishReal(
    t.db(),
    await t.workspace(),
    [split, ["sleep", "wait", { amount: 1 }], send("ship", { n: number })],
    ["order > split", "split > sleep", "sleep > ship"],
  );
  t.work();
  const runId = await t.start(w, orders(1));
  await until(async () => (await parts(runId))[0]?.status === "waiting");
  const id = (await parts(runId))[0]?.id ?? "";
  await t.db().run.update({ where: { id }, data: { attempts: 9 } });
  await t.wakeNow(id);
  await t.ended(id);
  expect((await t.run(id)).status).toBe("failed");
  expect(await t.db().runStep.findMany({ where: { runId: id } })).toMatchObject(
    [{ nodeId: "sleep", status: "failed" }],
  );
});
