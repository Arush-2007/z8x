import { randomUUID } from "node:crypto";
import {
  pauseWorkflow,
  publishDraft,
  readDraft,
  readPlanEnd,
  runAgain,
  saveDraft,
  startTestRun,
  stopRun,
  type WorkflowScope,
} from "@z8x/adapters/postgres";
import {
  type JsonObject,
  type WorkflowDraft,
  workflowDraft,
} from "@z8x/core/contracts";
import { limits } from "@z8x/core/limits";
import { nodes } from "@z8x/nodes";
import { afterEach, beforeAll, beforeEach, expect, test } from "vitest";
import { type Answer, engineTest, until } from "./engine/setup";

const t = engineTest();
beforeAll(t.findUrl);

const workers: ReturnType<typeof t.worker>[] = [];
const work = (answer?: Answer) => {
  // Looks so rarely that a run starts in time only if something wakes it.
  const settings = { lookEveryMs: 60_000 };
  workers.push(t.worker({ answer, nodes, settings }));
};
afterEach(async () => {
  for (const worker of workers) worker.stop();
  await Promise.all(workers.splice(0).map(({ finished }) => finished));
});

// Otherwise a worker also starts what an earlier test left in the queue.
beforeEach(async () => {
  await db().run.deleteMany();
});

const step = (id: string, type: string, name: string, settings = {}) => ({
  id,
  type,
  name,
  settings,
  version: 1,
});

/** Says something, and sends it to a web address. */
const greeting = (text = "Hello"): WorkflowDraft =>
  workflowDraft.parse({
    inputs: [],
    steps: [
      step("begin", "manual-trigger", "MANUAL_TRIGGER_1"),
      step("text", "format-text", "FORMAT_TEXT_1", { text }),
      step("send", "http-request", "HTTP_REQUEST_1", {
        method: "POST",
        url: "https://outside.test",
        body: { text: "@<text.text>@" },
      }),
    ],
    lines: [
      { from: "begin", to: "text" },
      { from: "text", to: "send" },
    ],
  });

const scheduled = (...crons: string[]): WorkflowDraft =>
  workflowDraft.parse({
    inputs: [],
    steps: crons.map((cron, n) =>
      step(`s${n}`, "schedule-trigger", `SCHEDULE_TRIGGER_${n + 1}`, { cron }),
    ),
    lines: [],
  });

const db = () => t.database();

async function makeWorkflow(
  draft: WorkflowDraft = greeting(),
  workspace: { plan?: string; paidUntil?: Date } = {},
): Promise<WorkflowScope> {
  const { id: workspaceId } = await db().workspace.create({
    data: { name: "Test", ...workspace },
  });
  const { id: workflowId } = await db().workflow.create({
    data: { workspaceId, name: "Greeting", draft },
  });
  return { workspaceId, workflowId };
}

const publish = (scope: WorkflowScope, revision = 0) =>
  publishDraft(db(), scope, { revision, nodes });
const testRun = (scope: WorkflowScope, revision = 0, stepId?: string) =>
  startTestRun(db(), scope, { revision, nodes, stepId });
const save = (scope: WorkflowScope, revision: number, draft: WorkflowDraft) =>
  saveDraft(db(), scope, { draft, revision });
const versions = ({ workflowId }: WorkflowScope) =>
  db().workflowVersion.findMany({
    where: { workflowId },
    orderBy: { number: "asc" },
  });
const usageOf = async ({ workspaceId }: WorkflowScope) =>
  db().usage.findFirst({ where: { workspaceId } });
const runsUsed = async (scope: WorkflowScope) =>
  (await usageOf(scope))?.runs ?? 0;
const testRunsUsed = async (scope: WorkflowScope) =>
  (await usageOf(scope))?.testRuns ?? 0;

async function started(
  answer: Promise<{ result: string; runId?: string } | null>,
): Promise<string> {
  const { runId } = (await answer) ?? {};
  if (!runId) throw new Error("The run did not start");
  return runId;
}

// ----------------------------------------------------------------- Drafts

test("saves a draft, and says whether it differs from what is published", async () => {
  const scope = await makeWorkflow();
  expect(await readDraft(db(), scope)).toEqual({
    name: "Greeting",
    draft: greeting(),
    revision: 0,
    isPublished: false,
    hasChanges: true,
    pausedAt: null,
    pauseReason: null,
  });

  expect(await publish(scope)).toEqual({ result: "published", number: 1 });
  expect(await readDraft(db(), scope)).toMatchObject({
    isPublished: true,
    hasChanges: false,
  });

  // Moving a step or putting it in a box is saved, but nothing is new to publish.
  const moved = {
    ...greeting(),
    boxes: [
      {
        id: "box",
        name: "Greetings",
        colour: "teal" as const,
        isFolded: true,
        steps: ["text"],
      },
    ],
    layout: { text: { x: 10, y: -2.5 } },
  };
  expect(await save(scope, 0, moved)).toEqual({
    result: "saved",
    revision: 1,
    hasChanges: false,
  });
  expect(await save(scope, 1, greeting("Bye"))).toEqual({
    result: "saved",
    revision: 2,
    hasChanges: true,
  });
  expect(await readDraft(db(), scope)).toMatchObject({
    draft: greeting("Bye"),
    revision: 2,
    hasChanges: true,
  });
  // Changing it back leaves nothing to publish either.
  expect(await save(scope, 2, greeting())).toMatchObject({ hasChanges: false });
});

test("of two tabs that save at once, one is told that it is outdated", async () => {
  const scope = await makeWorkflow();
  const tabs = ["one", "two", "three", "four"].map((text) => greeting(text));
  const answers = await Promise.all(tabs.map((tab) => save(scope, 0, tab)));

  const winner = answers.findIndex((answer) => answer?.result === "saved");
  expect(answers.filter((answer) => answer?.result === "saved")).toHaveLength(
    1,
  );
  expect(answers.filter((answer) => answer?.result === "outdated")).toEqual(
    Array(3).fill({ result: "outdated", revision: 1 }),
  );
  expect(await readDraft(db(), scope)).toMatchObject({
    revision: 1,
    draft: tabs[winner],
  });
});

test("saving again after a lost answer is not a conflict", async () => {
  const scope = await makeWorkflow();
  await save(scope, 0, greeting("Bye"));
  expect(await save(scope, 0, greeting("Bye"))).toEqual({
    result: "saved",
    revision: 1,
    hasChanges: true,
  });
  expect(await save(scope, 0, greeting("Other"))).toEqual({
    result: "outdated",
    revision: 1,
  });
});

test("a draft may hold characters that Postgres refuses", async () => {
  const scope = await makeWorkflow();
  await save(scope, 0, greeting("a\0b \ud83d"));
  const saved = await readDraft(db(), scope);
  expect(saved?.draft.steps[1]?.settings.text).toBe("ab \ufffd");
  expect(await publish(scope, 1)).toMatchObject({ result: "published" });
});

// ------------------------------------------------------------- Publishing

test("does not publish a revision that the editor no longer shows", async () => {
  const scope = await makeWorkflow();
  await save(scope, 0, greeting("Bye"));
  const outdated = { result: "outdated", revision: 1 };
  expect(await publish(scope, 0)).toEqual(outdated);
  expect(await testRun(scope, 0)).toEqual(outdated);
  expect(await versions(scope)).toEqual([]);

  expect(await publish(scope, 1)).toEqual({ result: "published", number: 1 });
  const [version] = await versions(scope);
  expect(version?.document).toMatchObject(greeting("Bye"));
});

test("an older revision never goes live over a newer one", async () => {
  const scope = await makeWorkflow();
  // Holds the first tab after it has read and checked the draft, and before it
  // saves the version.
  let goOn = () => {};
  const held = new Promise<void>((resolve) => {
    goOn = resolve;
  });
  let isHeld = false;
  const slow = new Proxy(db(), {
    get(target, key) {
      const value = Reflect.get(target, key);
      if (typeof value !== "function") return value;
      if (key !== "$transaction") return value.bind(target);
      return async (...args: unknown[]) => {
        isHeld = true;
        await held;
        return Reflect.apply(value, target, args);
      };
    },
  });
  const first = publishDraft(slow, scope, { revision: 0, nodes });
  await until(() => isHeld);

  await save(scope, 0, greeting("Newer"));
  expect(await publish(scope, 1)).toEqual({ result: "published", number: 1 });
  goOn();
  expect(await first).toEqual({ result: "outdated", revision: 1 });
  expect((await versions(scope)).map(({ document }) => document)).toEqual([
    expect.objectContaining({ steps: greeting("Newer").steps }),
  ]);
  expect(await readDraft(db(), scope)).toMatchObject({ hasChanges: false });
});

test("gives the problems of a draft instead of publishing it", async () => {
  const draft = greeting("@<gone.text>@");
  draft.steps.push({
    ...step("alone", "code", "CODE_1", { code: "return 1" }),
    connectionId: null,
  });
  const scope = await makeWorkflow(draft);
  const refused = {
    result: "refused",
    problems: [
      {
        stepId: "text",
        setting: "text",
        kind: "reference",
        message: "“FORMAT_TEXT_1” uses a step that no longer exists (gone).",
      },
    ],
  };
  expect(await publish(scope)).toEqual(refused);
  expect(await testRun(scope)).toEqual(refused);
  expect(await versions(scope)).toEqual([]);

  // What is left is only a warning, about the step that never runs.
  for (const { id, settings } of draft.steps) {
    if (id === "text") settings.text = "Hello";
  }
  await save(scope, 0, draft);
  expect(await publish(scope, 1)).toMatchObject({ result: "published" });
});

test("says which trigger has a schedule that nobody can read", async () => {
  const scope = await makeWorkflow(scheduled("0 9 * * 1", "99 9 * * 1"));
  expect(await publish(scope)).toEqual({
    result: "refused",
    problems: [
      {
        stepId: "s1",
        setting: null,
        kind: "setting",
        message: expect.stringContaining("“SCHEDULE_TRIGGER_2” cannot start"),
      },
    ],
  });
  expect(await versions(scope)).toEqual([]);
  expect(await readDraft(db(), scope)).toMatchObject({ isPublished: false });
});

// -------------------------------------------------------------- Test runs

test("a test run goes through the real engine without publishing", async () => {
  const sent: unknown[] = [];
  work(({ body }) => {
    sent.push(body);
    return { body: { ok: true } };
  });
  const scope = await makeWorkflow(greeting("Good morning"));
  const runId = await started(testRun(scope));
  await t.settled([runId]);

  expect((await t.run(runId)).status).toBe("succeeded");
  expect(sent).toEqual([{ text: "Good morning" }]);
  expect((await t.steps(runId)).map(({ nodeId }) => nodeId)).toEqual(
    expect.arrayContaining(["text", "send"]),
  );
  expect(await versions(scope)).toMatchObject([{ isPrivate: true }]);
  expect(await readDraft(db(), scope)).toMatchObject({ isPublished: false });
  expect(await testRunsUsed(scope)).toBe(1);
  expect(await runsUsed(scope)).toBe(0);
});

test("testing the same draft again uses the same version", async () => {
  const scope = await makeWorkflow();
  await started(testRun(scope));
  await started(testRun(scope));
  await save(scope, 0, { ...greeting(), layout: { text: { x: 1, y: 1 } } });
  await started(testRun(scope, 1));
  expect(await versions(scope)).toHaveLength(1);

  await save(scope, 1, greeting("Bye"));
  await started(testRun(scope, 2));
  // A published version is never used for a test, because it could be held.
  await publish(scope, 2);
  await started(testRun(scope, 2));
  expect((await versions(scope)).map(({ isPrivate }) => isPrivate)).toEqual([
    true,
    true,
    false,
  ]);
  expect(await testRunsUsed(scope)).toBe(5);
});

test("a test run also goes while the workflow is paused, but not without a plan", async () => {
  work();
  const scope = await makeWorkflow();
  await pauseWorkflow(db(), scope);
  const runId = await started(testRun(scope));
  await t.settled([runId]);
  expect((await t.run(runId)).status).toBe("succeeded");

  await db().workspace.update({
    where: { id: scope.workspaceId },
    data: { paidUntil: new Date(Date.now() - 1000) },
  });
  const ended = { result: "plan-ended" };
  expect(await testRun(scope)).toEqual(ended);
  expect(await runAgain(db(), { ...scope, runId, nodes })).toEqual(ended);
  expect(await testRunsUsed(scope)).toBe(1);
});

test("starts at the manual trigger that was chosen", async () => {
  const draft = greeting();
  draft.steps.push({
    ...step("begin2", "manual-trigger", "MANUAL_TRIGGER_2"),
    connectionId: null,
  });
  const scope = await makeWorkflow(draft);
  const startNode = async (stepId?: string) =>
    (await t.run(await started(testRun(scope, 0, stepId)))).startNode;
  expect(await startNode()).toBe("begin");
  expect(await startNode("begin2")).toBe("begin2");
  const none = { result: "no-manual-trigger" };
  expect(await testRun(scope, 0, "text")).toEqual(none);
  expect(await testRun(await makeWorkflow(scheduled("0 9 * * 1")))).toEqual(
    none,
  );
});

test("test runs stop at their own limit of the month, also at once", async () => {
  const scope = await makeWorkflow();
  const runId = await started(testRun(scope));
  await db().usage.updateMany({
    where: { workspaceId: scope.workspaceId },
    // All the other runs of the month are used, which does not matter here.
    data: {
      testRuns: limits.testRunsPerMonth - 2,
      runs: limits.runsPerMonth.basic,
    },
  });
  const answers = await Promise.all(
    Array.from({ length: 6 }, (_, n) =>
      n % 2 ? testRun(scope) : runAgain(db(), { ...scope, runId, nodes }),
    ),
  );
  const results = answers.map((answer) => answer?.result);
  expect(results.filter((result) => result === "started")).toHaveLength(2);
  expect(
    results.filter((result) => result === "test-limit-reached"),
  ).toHaveLength(4);
  expect(await testRunsUsed(scope)).toBe(limits.testRunsPerMonth);
  expect(await runsUsed(scope)).toBe(limits.runsPerMonth.basic);
  const where = { workflowId: scope.workflowId };
  expect(await db().run.count({ where })).toBe(3);
});

// ------------------------------------------------------------------- Runs

const makeRun = async (
  scope: WorkflowScope,
  data: { status?: "waiting" | "paused" | "running" | "succeeded" } & Record<
    string,
    unknown
  > = {},
  triggerData: JsonObject[] = [{}],
) => {
  const [version] = await versions(scope);
  if (!version) throw new Error("Publish it first");
  const { id } = await db().run.create({
    data: {
      ...scope,
      workflowVersionId: version.id,
      startNode: "begin",
      triggerData,
      ...data,
    },
  });
  return id;
};

test("running a live run again counts toward the runs of the month", async () => {
  const scope = await makeWorkflow();
  await publish(scope);
  const runId = await makeRun(scope, { status: "succeeded" });
  await db().usage.create({
    data: {
      workspaceId: scope.workspaceId,
      month: new Date(new Date().toISOString().slice(0, 7)),
      runs: limits.runsPerMonth.basic - 2,
      testRuns: limits.testRunsPerMonth,
    },
  });
  const answers = await Promise.all(
    Array.from({ length: 5 }, () => runAgain(db(), { ...scope, runId, nodes })),
  );
  const results = answers.map((answer) => answer?.result);
  expect(results.filter((result) => result === "started")).toHaveLength(2);
  expect(results.filter((result) => result === "limit-reached")).toHaveLength(
    3,
  );
  expect(await runsUsed(scope)).toBe(limits.runsPerMonth.basic);

  await db().workspace.update({
    where: { id: scope.workspaceId },
    data: { plan: "ai-own-key" },
  });
  expect(await runAgain(db(), { ...scope, runId, nodes })).toMatchObject({
    result: "started",
  });
  expect(await testRunsUsed(scope)).toBe(limits.testRunsPerMonth);
});

test("runs an old run again with its own version and data", async () => {
  const sent: unknown[] = [];
  work(({ body }) => {
    sent.push(body);
    return {};
  });
  const scope = await makeWorkflow(greeting("Hello @<begin.name>@"));
  await publish(scope);
  const old = await makeRun(scope, { status: "succeeded", depth: 2 }, [
    { name: "Asha" },
  ]);
  await save(scope, 0, greeting("Something else"));
  await publish(scope, 1);

  const runId = await started(runAgain(db(), { ...scope, runId: old, nodes }));
  await t.settled([runId]);
  expect(sent).toEqual([{ text: "Hello Asha" }]);
  const [before, again] = [await t.run(old), await t.run(runId)];
  expect(again).toMatchObject({
    status: "succeeded",
    workflowVersionId: before.workflowVersionId,
    triggerData: [{ name: "Asha" }],
    depth: 0,
    duplicateKey: null,
  });
  expect(await runsUsed(scope)).toBe(1);

  const part = await makeRun(scope, { parentRunId: old, splitItem: 0 });
  expect(await runAgain(db(), { ...scope, runId: part, nodes })).toEqual({
    result: "part-of-a-split",
  });
});

test("stops a run that a worker is busy with after its step", async () => {
  let isSending = false;
  let answer = () => {};
  work(async () => {
    isSending = true;
    await new Promise<void>((resolve) => {
      answer = resolve;
    });
    return {};
  });
  const draft = greeting();
  draft.steps.push({
    ...step("after", "format-text", "FORMAT_TEXT_2", { text: "Sent" }),
    connectionId: null,
  });
  draft.lines.push({ from: "send", to: "after", branch: null });
  const scope = await makeWorkflow(draft);
  const runId = await started(testRun(scope));
  await until(() => isSending);

  expect(await stopRun(db(), { ...scope, runId })).toBe("stopping");
  expect((await t.run(runId)).status).toBe("running");
  answer();
  await t.settled([runId]);
  expect(await t.run(runId)).toMatchObject({
    status: "stopped",
    finishedAt: expect.any(Date),
  });
  const done = (await t.steps(runId)).map(({ nodeId }) => nodeId);
  expect(done).toContain("send");
  expect(done).not.toContain("after");
  expect(await stopRun(db(), { ...scope, runId })).toBe("over");
});

test("stops a run at once when no worker has it", async () => {
  const scope = await makeWorkflow();
  await publish(scope);
  const later = new Date(Date.now() + 86_400_000);
  const past = new Date(Date.now() - 1000);
  const ids = [
    await makeRun(scope, { wakeAt: later }),
    await makeRun(scope, { status: "waiting", wakeAt: later }),
    await makeRun(scope, { status: "paused" }),
    // Its worker has died.
    await makeRun(scope, {
      status: "running",
      claimedBy: "gone",
      claimExpiresAt: past,
    }),
  ];
  for (const runId of ids) {
    expect(await stopRun(db(), { ...scope, runId })).toBe("stopped");
    expect(await t.run(runId)).toMatchObject({
      status: "stopped",
      stopRequested: true,
      finishedAt: expect.any(Date),
      claimedBy: null,
    });
  }

  const over = await makeRun(scope, { status: "succeeded" });
  expect(await stopRun(db(), { ...scope, runId: over })).toBe("over");
  expect(await t.run(over)).toMatchObject({
    status: "succeeded",
    stopRequested: false,
  });
});

test("pausing keeps the reason of an earlier pause", async () => {
  const scope = await makeWorkflow();
  const pausedAt = new Date("2027-01-01T00:00:00Z");
  await db().workflow.update({
    where: { id: scope.workflowId },
    data: { pausedAt, pauseReason: "failures" },
  });
  expect(await pauseWorkflow(db(), scope)).toEqual({
    pausedAt,
    pauseReason: "failures",
  });
});

// ------------------------------------------------------------- Workspaces

test("nothing works on a workflow or run of another workspace", async () => {
  const theirs = await makeWorkflow();
  await publish(theirs);
  const runId = await makeRun(theirs);
  const { workspaceId } = await makeWorkflow();
  const everything = () =>
    Promise.all([
      db().workflow.findUnique({ where: { id: theirs.workflowId } }),
      versions(theirs),
      db().run.findMany({ where: { workflowId: theirs.workflowId } }),
      db().usage.findMany({ where: { workspaceId: theirs.workspaceId } }),
    ]);
  const before = await everything();

  for (const [workflowId, run] of [
    [theirs.workflowId, runId],
    [randomUUID(), randomUUID()],
    // What a person may type in the address of a page.
    ["new", "'; DROP TABLE runs; --"],
  ] as const) {
    const scope = { workspaceId, workflowId };
    expect(await readDraft(db(), scope)).toBeNull();
    expect(await save(scope, 0, greeting("Mine now"))).toBeNull();
    // The same draft must not be told apart from a missing one either.
    expect(await save(scope, 5, greeting())).toBeNull();
    expect(await publish(scope)).toBeNull();
    expect(await testRun(scope)).toBeNull();
    expect(await pauseWorkflow(db(), scope)).toBeNull();
    expect(await runAgain(db(), { workspaceId, runId: run, nodes })).toBeNull();
    expect(await stopRun(db(), { workspaceId, runId: run })).toBeNull();
  }
  expect(await everything()).toEqual(before);
  expect(await runsUsed({ workspaceId, workflowId: "" })).toBe(0);
});

test("a plan has ended when its last paid day is over", async () => {
  const database = db();
  const endOf = async (paidUntil: Date | null) => {
    const { id } = await database.workspace.create({
      data: { name: "Test", paidUntil, timeZone: "Asia/Kolkata" },
    });
    return readPlanEnd(database, { workspaceId: id });
  };
  const yesterday = new Date(Date.now() - 86_400_000);
  expect(await endOf(yesterday)).toEqual({
    at: yesterday,
    timeZone: "Asia/Kolkata",
  });
  expect(await endOf(new Date(Date.now() + 86_400_000))).toBeNull();
  expect(await endOf(null)).toBeNull();
});
