import {
  answerUnsure,
  cancelRuns,
  pauseWorkflow,
  planResume,
  type ResumeChoice,
  readRunProgress,
  resumeWorkflow,
  saveWorkflowVersion,
  stopRun,
} from "@z8x/adapters/postgres";
import type { HttpRequest, JsonObject, RunClaim } from "@z8x/core/contracts";
import { workflowDraft } from "@z8x/core/contracts";
import {
  BusyError,
  NoAnswerError,
  PermanentError,
} from "@z8x/core/node-format";
import { prepareVersion } from "@z8x/core/references";
import { afterEach, beforeAll, beforeEach, expect, test } from "vitest";
import { engineTest, numbers, pause, testNodes, until } from "./engine/setup";

const t = engineTest();
beforeAll(t.findUrl);
const db = () => t.database();

let workers: ReturnType<typeof t.worker>[] = [];
const stopWorkers = async () => {
  for (const worker of workers) worker.stop();
  await Promise.all(workers.map(({ finished }) => finished));
  workers = [];
};
afterEach(stopWorkers);
beforeEach(async () => {
  await db().run.deleteMany();
});

type Step = [id: string, type: string, settings?: JsonObject];
type Version = { steps: Step[]; lines: string[] };

/** What a door says to these numbers. */
const [FINE, BUSY, REFUSED] = [1, 2, 3];

/** Everything that was sent, such as `ask 1`, and what is told to wait. */
function outside() {
  const sent: string[] = [];
  const state = { asleep: true };
  const answer = ({ url, body }: HttpRequest) => {
    const what = url.split("/").at(-1);
    // Until prompt 6 builds the Wait node, an app that is busy for an hour
    // stands in for it.
    if (what === "rows") {
      if (state.asleep) throw new BusyError("Later", 3_600_000);
      return undefined;
    }
    const { n } = body as { n: number };
    if (what?.startsWith("door")) {
      if (n === BUSY && state.asleep) throw new BusyError("Later", 3_600_000);
      if (n === REFUSED) throw new PermanentError("No");
      return undefined;
    }
    sent.push(`${what} ${n}`);
    return undefined;
  };
  return { sent, state, answer };
}
type Outside = ReturnType<typeof outside>;

const work = (answer: Outside["answer"]) => {
  workers.push(t.worker({ answer }));
};

/** Publishes the next version of a workflow. */
async function publish(
  scope: { workspaceId: string; workflowId: string },
  { steps, lines }: Version,
) {
  const nodes = testNodes();
  const draft = workflowDraft.parse({
    inputs: [],
    steps: ([["begin", "begin"], ...steps] as Step[]).map(
      ([id, type, settings = {}]) => ({
        id,
        name: id.toUpperCase(),
        type,
        version: 1,
        settings,
      }),
    ),
    lines: lines.map((line) => {
      const [from = "", to = ""] = line.split(" > ");
      const [id, branch = null] = from.split(":");
      return { from: id, to, branch };
    }),
  });
  const saved = await saveWorkflowVersion(db(), {
    ...scope,
    document: prepareVersion(draft, nodes),
    isPrivate: false,
    nodes,
  });
  if (!saved) throw new Error("The workflow was not found");
  return { ...scope, workflowVersionId: saved.id };
}

async function makeWorkflow(version: Version) {
  const workspaceId = await t.workspace();
  const { id: workflowId } = await db().workflow.create({
    data: { workspaceId, name: "Test", draft: {} },
  });
  return publish({ workspaceId, workflowId }, version);
}

const APPLY: Step = ["apply", "ask", { n: "@<begin.n>@" }];
const SLEEP: Step = ["sleep", "rows", { count: 1, size: 1 }];
const IN_A_ROW = ["begin > apply", "apply > sleep", "sleep > follow"];
const follow = (n: string): Step => ["follow", "safe", { n }];
/** Sends an application, waits, and follows up with a number. */
const application = (n: string): Version => ({
  steps: [APPLY, SLEEP, follow(n)],
  lines: IN_A_ROW,
});

/** Runs until every run waits for its hour, and pauses the workflow. */
async function pausedHalfway(version: Version, items = [{ n: 1 }], count = 1) {
  const app = outside();
  const w = await makeWorkflow(version);
  work(app.answer);
  const ids = await t.start(w, items, count);
  await until(async () => {
    const asleep = await db().run.count({
      where: { id: { in: ids }, status: "queued", startedAt: { not: null } },
    });
    return asleep === count;
  });
  await pauseWorkflow(db(), w);
  return { ...w, w, app, ids, id: ids[0] ?? "" };
}

/** The hour is over. */
const wakeUp = async (app: Outside, ids: string[]) => {
  app.state.asleep = false;
  await db().run.updateMany({
    where: { id: { in: ids } },
    data: { wakeAt: new Date() },
  });
};

const plan = async (scope: { workspaceId: string; workflowId: string }) => {
  const found = await planResume(db(), scope);
  if (!found) throw new Error("There is nothing to resume");
  return found;
};
const resume = async (
  scope: { workspaceId: string; workflowId: string },
  choice: Partial<ResumeChoice> = {},
) =>
  resumeWorkflow(db(), scope, {
    seen: (await plan(scope)).seen,
    able: "continue",
    unable: "cancel",
    busy: "wait",
    ...choice,
  });

test("the corrected follow-up goes out, and the application is not sent again", async () => {
  const p = await pausedHalfway(application("7"));
  expect(p.app.sent).toEqual(["ask 1"]);
  await wakeUp(p.app, p.ids);
  await pause(500);
  // Its time has come, but it is held.
  expect(await t.run(p.id)).toMatchObject({ status: "queued" });

  await publish(p, application("8"));
  expect(await plan(p)).toMatchObject({
    version: 2,
    held: 1,
    overdue: 1,
    needAnswer: 0,
    older: 1,
    busy: 0,
    groups: [
      {
        runs: 1,
        canMove: true,
        toCome: [
          { name: "SLEEP", isBegun: true },
          { name: "FOLLOW", isBegun: false },
        ],
        tooLate: [],
      },
    ],
  });
  expect(await resume(p)).toEqual({
    result: "resumed",
    continued: 1,
    cancelled: 0,
  });
  await t.settled(p.ids);
  expect(p.app.sent).toEqual(["ask 1", "safe 8"]);
  expect((await t.run(p.id)).status).toBe("succeeded");
  expect(
    await readRunProgress(db(), { workspaceId: p.workspaceId, runId: p.id }),
  ).toMatchObject({ version: 2, firstVersion: 1 });
});

test.each<{
  what: string;
  before?: Version;
  after: Version;
  items?: JsonObject[];
  /** What is sent after resuming, or why the run cannot move. */
  sent?: string[];
  reason?: string;
  tooLate?: string[];
}>([
  {
    what: "a new step after the wait",
    after: {
      steps: [APPLY, SLEEP, ["extra", "one-by-one", { n: "3" }], follow("8")],
      lines: [
        "begin > apply",
        "apply > sleep",
        "sleep > extra",
        "extra > follow",
      ],
    },
    sent: ["one-by-one 3", "safe 8"],
  },
  {
    what: "a step that was already sent was changed",
    before: application("@<apply.n>@"),
    after: {
      steps: [["apply", "ask", { n: "5" }], SLEEP, follow("@<apply.n>@")],
      lines: IN_A_ROW,
    },
    sent: ["safe 1"],
    tooLate: ["APPLY"],
  },
  {
    what: "a step that was already sent was made again",
    after: {
      steps: [["again", "ask", { n: "@<begin.n>@" }], SLEEP, follow("8")],
      lines: ["begin > again", "again > sleep", "sleep > follow"],
    },
    reason: "Already past “APPLY”, which no longer exists.",
  },
  {
    what: "a new step before the wait",
    after: {
      steps: [APPLY, ["extra", "ask", { n: "3" }], SLEEP, follow("8")],
      lines: [
        "begin > apply",
        "apply > extra",
        "extra > sleep",
        "sleep > follow",
      ],
    },
    reason:
      "In the middle of “SLEEP”, and the lines that lead to it have changed.",
  },
  {
    what: "the use of a result of which only 20 of 30 items were kept",
    before: {
      steps: [["calc", "pass", { n: "@<begin.n>@" }], SLEEP, follow("7")],
      lines: ["begin > calc", "calc > sleep", "sleep > follow"],
    },
    after: {
      steps: [
        ["calc", "pass", { n: "@<begin.n>@" }],
        SLEEP,
        follow("@<calc.n>@"),
      ],
      lines: ["begin > calc", "calc > sleep", "sleep > follow"],
    },
    items: numbers(30),
    reason:
      "“FOLLOW” now uses what “CALC” gave, and only a part of that was saved.",
  },
  {
    what: "the use of what each of 30 sent items gave",
    before: application("7"),
    after: application("@<apply.n>@"),
    items: numbers(30),
    sent: numbers(30).map(({ n }) => `safe ${n}`),
  },
  {
    what: "the wait was deleted",
    after: {
      steps: [APPLY, follow("8")],
      lines: ["begin > apply", "apply > follow"],
    },
    reason: "In the middle of “SLEEP”, which no longer exists.",
  },
])("moving a run: $what", async (row) => {
  const { before = application("7"), after, items, sent, reason } = row;
  const p = await pausedHalfway(before, items as { n: number }[]);
  const sentBefore = p.app.sent.length;
  await publish(p, after);
  const { groups } = await plan(p);
  if (reason) {
    expect(groups).toEqual([{ runs: 1, canMove: false, reason }]);
  } else {
    expect(groups).toMatchObject([
      { canMove: true, tooLate: row.tooLate ?? [] },
    ]);
  }

  await wakeUp(p.app, p.ids);
  expect(await resume(p)).toMatchObject({ cancelled: reason ? 1 : 0 });
  await t.settled(p.ids);
  const after_ = p.app.sent.slice(sentBefore);
  expect(after_.toSorted()).toEqual((sent ?? []).toSorted());
  expect((await t.run(p.id)).status).toBe(reason ? "stopped" : "succeeded");
});

/** It passes a gate, waits on another path, and sends what came through the gate. */
const gated = (isDivided: boolean, n: string): Version => ({
  steps: [
    ["gate", "gate", { n: "@<begin.n>@", isDivided }],
    SLEEP,
    ["follow", "safe", { n }],
  ],
  lines: [
    "begin > gate",
    "begin > sleep",
    isDivided ? "gate:open > follow" : "gate > follow",
  ],
});

test.each([
  { what: "gets ways out", was: false, is: true },
  { what: "loses its ways out", was: true, is: false },
])("a run finishes the old way when a step that is done $what", async (row) => {
  const p = await pausedHalfway(gated(row.was, "7"));
  await publish(p, gated(row.is, "8"));
  expect((await plan(p)).groups).toEqual([
    {
      runs: 1,
      canMove: false,
      reason: "Already past “GATE”, which has other ways out now.",
    },
  ]);
  await wakeUp(p.app, p.ids);
  await resume(p, { unable: "finish" });
  await t.settled(p.ids);
  expect(p.app.sent).toEqual(["safe 7"]);
});

test.each([true, false])(
  "a run moves when the ways out of a step that is done stay as they were: %s",
  async (isDivided) => {
    const p = await pausedHalfway(gated(isDivided, "7"));
    await publish(p, gated(isDivided, "8"));
    expect((await plan(p)).groups).toMatchObject([{ canMove: true }]);
    await wakeUp(p.app, p.ids);
    await resume(p);
    await t.settled(p.ids);
    expect(p.app.sent).toEqual(["safe 8"]);
  },
);

/** Its only step before the last one is a door, and each item can stop there. */
const throughDoor = (type: string, isDivided: boolean): Version => ({
  steps: [
    ["door", type, { n: "@<begin.n>@", isDivided }],
    ["follow", "safe", { n: "@<begin.n>@" }],
  ],
  lines: ["begin > door", isDivided ? "door:open > follow" : "door > follow"],
});
const items = (...all: number[]) => all.map((n) => ({ n }));

test.each(
  ["door-read", "door-write"].flatMap((type) => [
    { type, what: "gets ways out", was: false },
    { type, what: "loses its ways out", was: true },
  ]),
)("a run finishes the old way when a half-done $type $what", async (row) => {
  const p = await pausedHalfway(
    throughDoor(row.type, row.was),
    items(FINE, BUSY, REFUSED),
  );
  await publish(p, throughDoor(row.type, !row.was));
  expect((await plan(p)).groups).toEqual([
    {
      runs: 1,
      canMove: false,
      reason: "In the middle of “DOOR”, which has other ways out now.",
    },
  ]);
  await wakeUp(p.app, p.ids);
  await resume(p, { unable: "finish" });
  await t.settled(p.ids);
  expect(p.app.sent.sort()).toEqual([`safe ${FINE}`, `safe ${BUSY}`]);
});

test.each(["door-read", "door-write"])(
  "a run moves in the middle of a %s that has not answered anything yet",
  async (type) => {
    const p = await pausedHalfway(throughDoor(type, false), items(BUSY));
    await publish(p, throughDoor(type, true));
    expect((await plan(p)).groups).toMatchObject([{ canMove: true }]);
    await wakeUp(p.app, p.ids);
    await resume(p);
    await t.settled(p.ids);
    expect(p.app.sent).toEqual([`safe ${BUSY}`]);
  },
);

test.each(
  ["door-read", "door-write"].flatMap((type) =>
    [true, false].map((isDivided) => ({ type, isDivided })),
  ),
)(
  "a run moves in the middle of a $type that stays as it was: $isDivided",
  async ({ type, isDivided }) => {
    const p = await pausedHalfway(
      throughDoor(type, isDivided),
      items(FINE, BUSY, REFUSED),
    );
    await publish(p, throughDoor(type, isDivided));
    expect((await plan(p)).groups).toMatchObject([{ canMove: true }]);
    await wakeUp(p.app, p.ids);
    await resume(p);
    await t.settled(p.ids);
    expect(p.app.sent.sort()).toEqual([`safe ${FINE}`, `safe ${BUSY}`]);
  },
);

test("runs that cannot move may finish with the old version", async () => {
  const p = await pausedHalfway(application("7"));
  await publish(p, {
    steps: [APPLY, follow("8")],
    lines: ["begin > apply", "apply > follow"],
  });
  await wakeUp(p.app, p.ids);
  expect(await resume(p, { able: "cancel", unable: "finish" })).toEqual({
    result: "resumed",
    continued: 1,
    cancelled: 0,
  });
  await t.settled(p.ids);
  expect(p.app.sent).toEqual(["ask 1", "safe 7"]);
  expect(await t.run(p.id)).toMatchObject({
    workflowVersionId: p.workflowVersionId,
    firstVersion: null,
  });
});

test("a list of which half was sent goes on with the corrected text", async () => {
  const app = outside();
  const version = (n: string): Version => ({
    steps: [["send", "one-by-one", { n }]],
    lines: ["begin > send"],
  });
  const w = await makeWorkflow(version("@<begin.n>@"));
  let left = 3;
  work((request) => {
    if (left === 0) throw new BusyError("Later", 3_600_000);
    left -= 1;
    return app.answer(request);
  });
  const ids = await t.start(w, numbers(5));
  await until(
    async () => (await t.run(ids[0] ?? "")).claimedBy === null && left === 0,
  );
  await pauseWorkflow(db(), w);
  await publish(w, version("1@<begin.n>@"));
  expect((await plan(w)).groups).toEqual([
    {
      runs: 1,
      canMove: true,
      toCome: [{ name: "SEND", isBegun: true }],
      tooLate: [],
    },
  ]);
  left = 99;
  await wakeUp(app, ids);
  await resume(w);
  await t.settled(ids);
  expect(app.sent).toEqual([0, 1, 2, 13, 14].map((n) => `one-by-one ${n}`));
});

test("resuming without a new version changes no run", async () => {
  const p = await pausedHalfway(application("7"));
  expect(await plan(p)).toMatchObject({ held: 1, overdue: 0, older: 0 });
  expect(await resume(p)).toMatchObject({ result: "resumed", continued: 1 });
  await wakeUp(p.app, p.ids);
  await t.settled(p.ids);
  expect(p.app.sent).toEqual(["ask 1", "safe 7"]);
  expect((await t.run(p.id)).firstVersion).toBeNull();
});

test("runs that have not begun start with the live version", async () => {
  const app = outside();
  app.state.asleep = false;
  const w = await makeWorkflow(application("7"));
  await pauseWorkflow(db(), w);
  const ids = await t.start(w, [{ n: 1 }], 3);
  await publish(w, application("8"));
  work(app.answer);
  await pause(400);
  expect(app.sent).toEqual([]);
  expect(await plan(w)).toMatchObject({ held: 3, overdue: 3 });
  await resume(w);
  await t.settled(ids);
  expect(app.sent.filter((what) => what === "safe 8")).toHaveLength(3);
  // They began with it, so there is nothing to tell.
  expect((await t.run(ids[0] ?? "")).firstVersion).toBeNull();
});

test("publishing while the question is open does nothing but show the new state", async () => {
  const p = await pausedHalfway(application("7"));
  await publish(p, application("8"));
  const { seen } = await plan(p);
  await publish(p, application("9"));
  const answer = await resume(p, { seen });
  expect(answer).toMatchObject({ result: "changed", plan: { version: 3 } });
  const { pausedAt } = await db().workflow.findUniqueOrThrow({
    where: { id: p.workflowId },
  });
  expect(pausedAt).not.toBeNull();
  expect((await t.run(p.id)).workflowVersionId).toBe(p.workflowVersionId);

  // A run that somebody stopped is another state, too.
  const { seen: newer } = await plan(p);
  await stopRun(db(), { workspaceId: p.workspaceId, runId: p.id });
  expect(await resume(p, { seen: newer })).toMatchObject({
    result: "changed",
    plan: { held: 0 },
  });
});

test("of people who resume at the same moment, one decides", async () => {
  const p = await pausedHalfway(application("7"), [{ n: 1 }], 5);
  await publish(p, application("8"));
  const { seen } = await plan(p);
  const answers = await Promise.all(
    (["continue", "cancel", "continue", "cancel"] as const).map((able) =>
      resumeWorkflow(db(), p, { seen, able, unable: "cancel", busy: "wait" }),
    ),
  );
  expect(answers.map((answer) => answer?.result).toSorted()).toEqual([
    "not-paused",
    "not-paused",
    "not-paused",
    "resumed",
  ]);
  const winner = answers.find((answer) => answer?.result === "resumed");
  const stopped = await db().run.count({ where: { status: "stopped" } });
  expect(winner).toMatchObject({ cancelled: stopped, continued: 5 - stopped });
});

test("a run that a worker has when the workflow is paused goes on until it waits", async () => {
  const app = outside();
  const w = await makeWorkflow(application("7"));
  const sending = Promise.withResolvers<void>();
  const answered = Promise.withResolvers<void>();
  work((async (request: HttpRequest) => {
    if (request.url.endsWith("/ask")) {
      sending.resolve();
      await answered.promise;
    }
    return app.answer(request);
  }) as never);
  const [id = ""] = await t.start(w);
  await sending.promise;
  await pauseWorkflow(db(), w);
  await publish(w, application("8"));
  // It is not held yet, and would send the mistake if the workflow went on now.
  expect(await plan(w)).toMatchObject({ held: 0, busy: 1 });
  expect(await resume(w)).toMatchObject({
    result: "changed",
    plan: { busy: 1 },
  });
  answered.resolve();
  await until(async () => (await t.run(id)).status === "queued");
  expect(await plan(w)).toMatchObject({ held: 1, busy: 0 });
  await wakeUp(app, [id]);
  await resume(w);
  await t.settled([id]);
  expect(app.sent).toEqual(["ask 1", "safe 8"]);
});

test("a run that is busy keeps its version only if the person accepts it", async () => {
  const app = outside();
  app.state.asleep = false;
  const answered = Promise.withResolvers<void>();
  const w = await makeWorkflow(application("7"));
  const [id = ""] = await t.start(w);
  workers.push(
    t.worker({
      answer: async (request) => {
        if (request.url.endsWith("ask")) await answered.promise;
        return app.answer(request);
      },
    }),
  );
  await until(async () => (await t.run(id)).status === "running");
  await pauseWorkflow(db(), w);
  // The live version is still its own, so there is nothing to wait for.
  expect(await plan(w)).toMatchObject({ busy: 0 });
  await publish(w, application("8"));
  expect(await resume(w, { busy: "keep" })).toMatchObject({
    result: "resumed",
    continued: 0,
  });
  answered.resolve();
  await t.settled([id]);
  expect(app.sent).toEqual(["ask 1", "safe 7"]);
});

test.each(["continue", "finish"] as const)(
  "a worker that froze cannot take back a run that went on without it: %s",
  async (choice) => {
    const w = await makeWorkflow(application("7"));
    const [id = ""] = await t.start(w);
    const { runs } = t.adapters();
    const [claim] = await runs.claimRuns({
      workerId: "frozen",
      atMost: 1,
      runsAtOncePerWorkspace: 5,
      runsAtOncePerWorkflow: 1,
      claimForMs: 30_000,
    });
    if (!claim) throw new Error("Nothing was claimed");
    await db().runStep.create({
      data: {
        workspaceId: w.workspaceId,
        runId: id,
        nodeId: "apply",
        status: "succeeded",
        output: { kind: "full", items: [{}] },
        itemOrigins: [[0]],
        startedAt: new Date(),
        finishedAt: new Date(),
      },
    });
    // It has not been heard of for longer than its claim lasts.
    await db().run.update({
      where: { id },
      data: { claimExpiresAt: new Date(Date.now() - 1_000) },
    });
    await pauseWorkflow(db(), w);
    await publish(
      w,
      choice === "continue"
        ? application("8")
        : { steps: [follow("8")], lines: ["begin > follow"] },
    );
    await resume(w, { unable: "finish" });
    expect(await t.run(id)).toMatchObject({
      status: "running",
      claimedBy: null,
    });
    const { held } = await runs.saveResults(
      claim,
      {
        steps: [],
        inFlight: null,
        activeMs: 0,
        costUsd: 0,
        remember: [],
        changes: [],
      },
      { claimForMs: 30_000 },
    );
    expect(held).toBe(false);

    // Another worker takes it at once.
    const app = outside();
    app.state.asleep = false;
    work(app.answer);
    await t.settled([id]);
    expect(app.sent).toEqual([choice === "continue" ? "safe 8" : "safe 7"]);
  },
);

test("a worker that froze and takes its moved run again lets go of the old version", async () => {
  const w = await makeWorkflow(application("7"));
  const [id = ""] = await t.start(w);
  const { runs } = t.adapters();
  const claim = async () => {
    const [claimed] = await runs.claimRuns({
      workerId: "the only one",
      atMost: 1,
      runsAtOncePerWorkspace: 5,
      runsAtOncePerWorkflow: 1,
      claimForMs: 30_000,
    });
    if (!claimed) throw new Error("Nothing was claimed");
    return claimed;
  };
  const save = (claimed: RunClaim) =>
    runs.saveResults(
      claimed,
      {
        steps: [],
        inFlight: null,
        activeMs: 0,
        costUsd: 0,
        remember: [],
        changes: [],
      },
      { claimForMs: 30_000 },
    );
  const first = await claim();
  await db().run.update({
    where: { id },
    data: { claimExpiresAt: new Date(Date.now() - 1_000) },
  });
  await pauseWorkflow(db(), w);
  await publish(w, application("8"));
  await resume(w);

  const second = await claim();
  expect(second).toMatchObject({ runId: id, workerId: first.workerId });
  expect(await save(first)).toMatchObject({ held: false });
  expect(
    await runs.loadRun(first, { withWorkflow: true, withOutputs: true }),
  ).toBeNull();
  expect(await save(second)).toMatchObject({ held: true });
});

test("runs whose worker died are held, and a send in doubt keeps its question", async () => {
  const app = outside();
  app.state.asleep = false;
  const w = await makeWorkflow(application("7"));
  const [id = ""] = await t.start(w);
  // As a worker leaves it that dies while it sends.
  await db().run.update({
    where: { id },
    data: {
      status: "running",
      startedAt: new Date(),
      claimedBy: "gone",
      claimExpiresAt: new Date(Date.now() - 1_000),
      inFlight: { stepId: "apply", itemIndexes: [0] },
    },
  });
  await pauseWorkflow(db(), w);
  work(app.answer);
  await pause(400);
  expect((await t.run(id)).claimedBy).toBe("gone");

  const without: Version = { steps: [follow("8")], lines: ["begin > follow"] };
  await publish(w, without);
  expect((await plan(w)).groups).toEqual([
    {
      runs: 1,
      canMove: false,
      reason: "In the middle of “APPLY”, which no longer exists.",
    },
  ]);
  await publish(w, application("8"));
  await resume(w);
  await until(async () => (await t.run(id)).status === "paused");
  expect(app.sent).toEqual([]);
});

test("a run that waits for a person is moved, and still needs the answer", async () => {
  const app = outside();
  app.state.asleep = false;
  const w = await makeWorkflow(application("7"));
  work(((request: HttpRequest) => {
    if (request.url.endsWith("/ask")) throw new NoAnswerError("No answer");
    return app.answer(request);
  }) as never);
  const [id = ""] = await t.start(w);
  await until(async () => (await t.run(id)).status === "paused");
  await pauseWorkflow(db(), w);
  await publish(w, application("8"));
  expect(await plan(w)).toMatchObject({ held: 1, overdue: 0, needAnswer: 1 });
  await resume(w);
  await pause(300);
  expect(app.sent).toEqual([]);
  const { workspaceId } = w;
  await answerUnsure(db(), {
    workspaceId,
    runId: id,
    stepId: "apply",
    itemIndex: 0,
    answer: "arrived",
  });
  await t.settled([id]);
  expect(app.sent).toEqual(["safe 8"]);
});

test("cancelling stops the runs of the workflow, but no test run and no other workflow", async () => {
  const p = await pausedHalfway(application("7"), [{ n: 1 }], 3);
  const other = await pausedHalfway(application("7"));
  await stopWorkers();
  const tried = await db().workflowVersion.create({
    data: {
      workspaceId: p.workspaceId,
      workflowId: p.workflowId,
      number: 9,
      document: {},
      isPrivate: true,
    },
  });
  const [test_ = ""] = await t.start({ ...p.w, workflowVersionId: tried.id });
  const [busy = ""] = await t.start(p.w);
  await db().run.update({
    where: { id: busy },
    data: {
      status: "running",
      claimExpiresAt: new Date(Date.now() + 60_000),
    },
  });
  expect(await cancelRuns(db(), p)).toEqual({ stopped: 3, stopping: 1 });
  expect(await t.run(p.id)).toMatchObject({
    status: "stopped",
    finishedAt: expect.any(Date),
  });
  expect(await t.run(busy)).toMatchObject({
    status: "running",
    stopRequested: true,
  });
  expect((await t.run(test_)).status).toBe("queued");
  expect((await t.run(other.id)).status).toBe("queued");
  expect(await cancelRuns(db(), p)).toEqual({ stopped: 0, stopping: 1 });
});

test("only failures since the last resume pause a workflow again", async () => {
  const w = await makeWorkflow({
    steps: [["pass", "pass", { n: "none @<begin.n>@" }]],
    lines: ["begin > pass"],
  });
  work(() => undefined);
  const isPaused = async () =>
    (await db().workflow.findUniqueOrThrow({ where: { id: w.workflowId } }))
      .pausedAt !== null;
  const ids = await t.start(w, [{ n: 1 }], 15);
  await until(isPaused);
  // The other five are held. They go on, and fail as well.
  expect(await plan(w)).toMatchObject({ held: 5 });
  await resume(w);
  await t.settled(ids);
  expect(await isPaused()).toBe(false);
  await t.settled(await t.start(w, [{ n: 1 }], 4));
  expect(await isPaused()).toBe(false);
  await t.settled(await t.start(w));
  expect(await isPaused()).toBe(true);
});

test("thousands of held runs are checked and moved together", async () => {
  const w = await makeWorkflow(application("7"));
  await pauseWorkflow(db(), w);
  await t.start(w, [{ n: 1 }], 5_000);
  await publish(w, application("8"));
  const startedAt = Date.now();
  expect(await plan(w)).toMatchObject({
    held: 5_000,
    groups: [{ runs: 5_000 }],
  });
  expect(await resume(w)).toMatchObject({ continued: 5_000 });
  expect(Date.now() - startedAt).toBeLessThan(4_000);
});

test("nobody pauses, plans, resumes or cancels in another workspace", async () => {
  const p = await pausedHalfway(application("7"));
  const { seen } = await plan(p);
  const scope = { ...p, workspaceId: await t.workspace() };
  const before = await t.run(p.id);
  expect(await pauseWorkflow(db(), scope)).toBeNull();
  expect(await planResume(db(), scope)).toBeNull();
  const choice = {
    seen,
    able: "cancel",
    unable: "cancel",
    busy: "wait",
  } as const;
  expect(await resumeWorkflow(db(), scope, choice)).toBeNull();
  expect(await cancelRuns(db(), scope)).toEqual({ stopped: 0, stopping: 0 });
  expect(await t.run(p.id)).toEqual(before);
});
