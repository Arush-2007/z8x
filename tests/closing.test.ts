import {
  closeWorkflow,
  createWorkflow,
  listKeptEvents,
  listNotices,
  listWorkflows,
  pauseWorkflow,
  planResume,
  publishDraft,
  readDashboardWorkflow,
  readDraft,
  readRunProgress,
  readWorkflow,
  renameWorkflow,
  runAgain,
  saveDraft,
  saveWorkflowVersion,
  startTestRun,
  triggerStore,
} from "@z8x/adapters/postgres";
import { prepareVersion } from "@z8x/core/references";
import { nodes } from "@z8x/nodes";
import { beforeAll, expect, onTestFinished, test } from "vitest";
import { engineTest, sentNumber, until } from "./engine/setup";
import {
  makeConnection,
  publish,
  runsOf,
  type Scope,
  startLoop,
  testNodes,
} from "./trigger-setup";

const t = engineTest();
beforeAll(t.findUrl);
const db = () => t.database();

const FORM = { form: { type: "google-form" } };
const SCHEDULE = {
  daily: { type: "test-schedule", settings: { cron: "0 9 * * *" } },
};
const NOW = { triggerData: [{}], startNode: "form" };

const stateOf = async ({ workflowId }: Scope) =>
  (await runsOf(db(), { workflowId })).map(({ status }) => status);
const list = (workspaceId: string, isClosed: boolean) =>
  listWorkflows(db(), {
    workspaceId,
    isClosed,
    search: "",
    page: 1,
    pageSize: 5,
  });
const send = (trigger: { id: string; workspaceId: string }, key: string) =>
  triggerStore(db()).startFromWebhook(trigger, {
    triggerId: trigger.id,
    items: [{ key }],
    duplicateKey: key,
    depth: 0,
  });

test("closing moves a workflow to the closed ones, and its dashboard stays", async () => {
  const workspaceId = await t.workspace();
  const { workflowId } = await publish(db(), { workspaceId }, FORM);
  const other = await createWorkflow(db(), { workspaceId, name: "Other" });
  const scope = { workspaceId, workflowId };
  await pauseWorkflow(db(), scope);
  expect(await list(workspaceId, false)).toMatchObject({
    workflows: [
      { id: other.id, isPublished: false, stopped: null, isPaused: false },
      { id: workflowId, isPublished: true, stopped: "person", isPaused: true },
    ],
    current: 2,
    closed: 0,
  });

  expect(await closeWorkflow(db(), scope)).toBe(true);
  expect(await list(workspaceId, false)).toMatchObject({
    workflows: [{ id: other.id }],
    current: 1,
    closed: 1,
  });
  expect(await list(workspaceId, true)).toMatchObject({
    workflows: [
      { id: workflowId, stopped: "closed", closedAt: expect.any(Date) },
    ],
    current: 1,
    closed: 1,
  });
  expect(await readDashboardWorkflow(db(), scope)).toMatchObject({
    stopped: "closed",
    closedAt: expect.any(Date),
    nextRunAt: null,
    steps: { steps: [{ id: "form" }] },
  });
  // Only once, so the day on which it was closed stays.
  expect(await closeWorkflow(db(), scope)).toBe(false);
});

test("nobody can close a workflow of another workspace", async () => {
  const workspaceId = await t.workspace();
  const scope = await publish(db(), { workspaceId }, FORM);
  const [run] = await db().run.createManyAndReturn({
    data: {
      workspaceId,
      workflowId: scope.workflowId,
      workflowVersionId: scope.versionId,
      ...NOW,
    },
  });
  const stranger = await t.workspace();
  const { workflowId } = scope;
  expect(await closeWorkflow(db(), { workspaceId: stranger, workflowId })).toBe(
    false,
  );
  expect(await closeWorkflow(db(), { workspaceId, workflowId: "new" })).toBe(
    false,
  );
  expect(await stateOf(scope)).toEqual(["queued"]);
  expect(await db().trigger.count({ where: { workflowId } })).toBe(1);
  expect(run?.status).toBe("queued");
  expect(await list(stranger, true)).toMatchObject({ closed: 0 });
});

test("a closed workflow ends what is open, and forgets its events", async () => {
  const workspaceId = await t.workspace();
  const scope = await publish(db(), { workspaceId }, FORM);
  const test = await publish(db(), scope, FORM, { isPrivate: true });
  const { workflowId } = scope;
  const states = [
    "queued",
    "waiting",
    "paused",
    "kept",
    "succeeded",
    "failed",
  ] as const;
  await db().run.createMany({
    data: [
      ...states.map((status) => ({ status, version: scope.versionId })),
      { status: "queued" as const, version: test.versionId },
    ].map(({ status, version }) => ({
      workspaceId,
      workflowId,
      workflowVersionId: version,
      status,
      ...(status === "kept" && { keptBecause: "failures" }),
      ...NOW,
    })),
  });
  await db().workflow.update({
    where: { id: workflowId },
    data: { pausedAt: new Date(), pauseReason: "failures" },
  });
  const kinds = async () =>
    (await listNotices(db(), { workspaceId })).map(({ kind }) => kind);
  expect(await kinds()).toEqual(
    expect.arrayContaining(["workflow-paused", "events-kept"]),
  );

  await closeWorkflow(db(), scope);
  expect((await stateOf(scope)).sort()).toEqual([
    "failed",
    "stopped",
    "stopped",
    "stopped",
    "stopped",
    "stopped",
    "succeeded",
  ]);
  expect(await listKeptEvents(db(), { workspaceId })).toEqual([]);
  expect(await kinds()).toEqual(["run-failed"]);
});

test("nothing starts a closed workflow: no address, schedule, check or person", async () => {
  const workspaceId = await t.workspace();
  const connectionId = await makeConnection(db(), workspaceId);
  const scope = await publish(
    db(),
    { workspaceId },
    {
      ...FORM,
      ...SCHEDULE,
      sheet: {
        type: "test-sheet",
        connectionId,
        settings: { sheet: "one", tab: "A" },
      },
    },
  );
  const { workflowId, versionId } = scope;
  const trigger = await db().trigger.findFirstOrThrow({
    where: { workflowId, type: "google-form" },
  });
  expect(await send(trigger, "before")).toBe("started");
  const [run] = await runsOf(db(), scope);
  if (!run) throw new Error("The form has started a run");
  await db().trigger.updateMany({
    where: { workflowId, type: "test-schedule" },
    data: { nextRunAt: new Date(Date.now() - 1000) },
  });

  await closeWorkflow(db(), scope);
  expect(await triggerStore(db()).findWebhook(trigger.webhookToken)).toBeNull();
  // One that was read a moment before it was closed.
  expect(await send(trigger, "after")).not.toBe("started");
  startLoop(db(), testNodes());
  await new Promise((resolve) => setTimeout(resolve, 1500));

  expect(await runAgain(db(), { workspaceId, runId: run.id, nodes })).toEqual({
    result: "closed",
  });
  expect(
    await readRunProgress(db(), { workspaceId, runId: run.id }),
  ).toMatchObject({ isClosed: true, status: "stopped" });
  const { draft, draftRevision: revision } =
    await db().workflow.findUniqueOrThrow({ where: { id: workflowId } });
  const parsed = draft as never;
  for (const answer of [
    await startTestRun(db(), scope, { revision, nodes: testNodes() }),
    await publishDraft(db(), scope, { revision, nodes: testNodes() }),
    await saveDraft(db(), scope, { draft: parsed, revision }),
    await saveWorkflowVersion(db(), {
      ...scope,
      document: prepareVersion(parsed, testNodes()),
      isPrivate: false,
      nodes: testNodes(),
    }),
    await readDraft(db(), scope),
    await pauseWorkflow(db(), scope),
    await planResume(db(), scope),
  ]) {
    expect(answer).toBeNull();
  }
  expect(await renameWorkflow(db(), { ...scope, name: "New" })).toBe(false);
  expect(await readWorkflow(db(), scope)).toMatchObject({
    name: "Test",
    closedAt: expect.any(Date),
  });
  expect(await stateOf(scope)).toEqual(["stopped"]);
  expect(await db().workflowVersion.count({ where: { workflowId } })).toBe(1);
  expect(
    await db().workflow.findUniqueOrThrow({ where: { id: workflowId } }),
  ).toMatchObject({ activeVersionId: versionId });
});

test("a run that a worker has ends after its step, also if the worker dies", async () => {
  const workspaceId = await t.workspace();
  const workflow = await t.workflow(
    workspaceId,
    [
      ["first", "ask", { n: "@<begin.n>@" }],
      ["second", "ask", { n: "@<first.n>@" }],
    ],
    ["begin > first", "first > second"],
  );
  const sent: number[] = [];
  const answers = Promise.withResolvers<void>();
  const worker = t.worker({
    answer: async (request) => {
      sent.push(sentNumber(request));
      await answers.promise;
      return undefined;
    },
  });
  onTestFinished(async () => {
    worker.stop();
    await worker.finished;
  });
  const [id = ""] = await t.start(workflow, [{ n: 1 }]);
  await until(() => sent.length === 1);
  await closeWorkflow(db(), workflow);
  expect(await t.run(id)).toMatchObject({
    status: "running",
    stopRequested: true,
  });
  answers.resolve();
  await t.settled([id]);
  expect((await t.run(id)).status).toBe("stopped");
  expect(sent).toHaveLength(1);

  // Its worker is gone, and it was told to stop. The next worker ends it.
  const lost = await db().run.create({
    data: {
      workspaceId,
      workflowId: workflow.workflowId,
      workflowVersionId: workflow.workflowVersionId,
      startNode: "begin",
      triggerData: [{ n: 2 }],
      status: "running",
      claimedBy: "gone",
      claimExpiresAt: new Date(Date.now() - 1000),
      startedAt: new Date(),
      stopRequested: true,
    },
  });
  await t.settled([lost.id]);
  expect((await t.run(lost.id)).status).toBe("stopped");
  expect(sent).toHaveLength(1);
});

test("closing at the same moment as events and re-runs leaves no run open", async () => {
  const workspaceId = await t.workspace();
  await db().workspace.update({
    where: { id: workspaceId },
    data: { plan: "ai-included" },
  });
  for (let round = 0; round < 5; round += 1) {
    const scope = await publish(db(), { workspaceId }, FORM);
    const trigger = await db().trigger.findFirstOrThrow({
      where: { workflowId: scope.workflowId },
    });
    await send(trigger, "first");
    const [run] = await runsOf(db(), scope);
    const all = Array.from({ length: 12 }, (_, at) =>
      at === 6
        ? closeWorkflow(db(), scope)
        : at % 2
          ? send(trigger, `event ${at}`)
          : runAgain(db(), { workspaceId, runId: run?.id ?? "", nodes }),
    );
    await Promise.all(all);
    expect(new Set(await stateOf(scope))).toEqual(new Set(["stopped"]));
  }
});
