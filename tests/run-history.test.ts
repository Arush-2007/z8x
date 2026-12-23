import {
  glanceAtRuns,
  listNotices,
  listRuns,
  listWorkflowNames,
  readRunProgress,
  readRunTrail,
  runStats,
} from "@z8x/adapters/postgres";
import { limits } from "@z8x/core/limits";
import { beforeAll, expect, test } from "vitest";
import type { Prisma } from "../packages/adapters/postgres/generated/client";
import { engineTest } from "./engine/setup";
import { post, publishReal } from "./real-workflow";

const t = engineTest();
beforeAll(t.findUrl);

const minutesAgo = (minutes: number) => new Date(Date.now() - minutes * 60_000);

/** Each call gives a new workspace with one workflow named “Test”. */
async function setUp(options: Parameters<typeof t.workflow>[3] = {}) {
  const workspaceId = await t.workspace();
  const workflow = await t.workflow(
    workspaceId,
    [["send", "ask", { n: "@<begin.n>@" }]],
    ["begin > send"],
    options,
  );
  const add = (run: Partial<Prisma.RunUncheckedCreateInput> = {}) =>
    t.database().run.create({
      data: {
        ...workflow,
        startNode: "begin",
        triggerData: [{ n: 1 }],
        ...run,
      },
    });
  const addStep = (
    runId: string,
    step: Partial<Prisma.RunStepUncheckedCreateInput>,
  ) =>
    t.database().runStep.create({
      data: {
        workspaceId,
        runId,
        nodeId: "send",
        itemIndex: -1,
        status: "failed",
        ...step,
      },
    });
  return { ...workflow, add, addStep };
}

const all = { status: null, workflowId: null, page: 1, pageSize: 5 };

test("the list has the newest runs first, in pages, and filters", async () => {
  const w = await setUp();
  const { workspaceId } = w;
  for (let at = 0; at < 12; at += 1) {
    await w.add({
      createdAt: minutesAgo(at),
      status: at % 3 === 0 ? "failed" : "succeeded",
    });
  }
  const other = await t.workflow(workspaceId, [], []);
  await w.add({ ...other, createdAt: minutesAgo(100) });

  const list = (options: Partial<typeof all>) =>
    listRuns(t.database(), { workspaceId, ...all, ...options });
  const first = await list({});
  expect(first).toMatchObject({ page: 1, pages: 3 });
  const times = first.runs.map(({ createdAt }) => createdAt.getTime());
  expect(times).toEqual(times.toSorted((a, b) => b - a));
  expect((await list({ page: 3 })).runs).toHaveLength(3);
  // An old address may ask for a page that is not there any more.
  expect(await list({ page: 99 })).toMatchObject({ page: 3 });
  expect(await list({ page: -4 })).toMatchObject({ page: 1 });

  const failed = await listRuns(t.database(), {
    workspaceId,
    ...all,
    status: "failed",
  });
  expect(failed.runs).toHaveLength(4);
  const ofOther = await listRuns(t.database(), {
    workspaceId,
    ...all,
    workflowId: other.workflowId,
  });
  expect(ofOther.runs).toMatchObject([{ workflowId: other.workflowId }]);
  const unknown = await listRuns(t.database(), {
    workspaceId,
    ...all,
    workflowId: "not an id",
  });
  expect(unknown).toEqual({ runs: [], page: 1, pages: 1 });
});

test("a run in the queue says what holds it", async () => {
  const w = await setUp();
  const { workspaceId } = w;
  await w.add();
  const heldBy = async () => {
    const { runs } = await listRuns(t.database(), { workspaceId, ...all });
    const [run] = runs;
    const progress = await readRunProgress(t.database(), {
      workspaceId,
      runId: run?.id ?? "",
    });
    const [glance] = await glanceAtRuns(t.database(), [
      { workspaceId, runId: run?.id ?? "" },
    ]);
    expect(progress?.held).toBe(run?.held);
    expect(glance?.held).toBe(run?.held);
    return run?.held;
  };
  const setWorkflow = (data: Prisma.WorkflowUpdateInput) =>
    t.database().workflow.update({ where: { id: w.workflowId }, data });
  const setPaidUntil = (paidUntil: Date) =>
    t
      .database()
      .workspace.update({ where: { id: workspaceId }, data: { paidUntil } });

  expect(await heldBy()).toBeNull();
  await setPaidUntil(minutesAgo(1));
  expect(await heldBy()).toBe("unpaid");
  await setPaidUntil(minutesAgo(-60));
  expect(await heldBy()).toBeNull();
  await setWorkflow({ pausedAt: new Date(), pauseReason: null });
  expect(await heldBy()).toBe("person");
  await setWorkflow({ pauseReason: "failures" });
  expect(await heldBy()).toBe("failures");
  const setRun = (data: Prisma.RunUpdateManyMutationInput) =>
    t.database().run.updateMany({ where: { workspaceId }, data });
  // One that has begun waits as well, but not while a worker is busy with it.
  await setRun({ startedAt: new Date(), status: "waiting" });
  expect(await heldBy()).toBe("failures");
  await setRun({ status: "running", claimExpiresAt: minutesAgo(-1) });
  expect(await heldBy()).toBeNull();
  await setRun({ claimExpiresAt: minutesAgo(1) });
  expect(await heldBy()).toBe("failures");
  await setRun({ status: "paused" });
  expect(await heldBy()).toBeNull();
});

test("a paused workflow does not hold a run that tries the draft", async () => {
  const w = await setUp({ isPrivate: true });
  await w.add();
  await t.database().workflow.update({
    where: { id: w.workflowId },
    data: { pausedAt: new Date() },
  });
  const { runs } = await listRuns(t.database(), { ...w, ...all });
  expect(runs).toMatchObject([{ isTest: true, held: null }]);
});

test("the numbers count the last 30 days", async () => {
  const w = await setUp();
  const took = (ms: number) => {
    const startedAt = minutesAgo(10);
    return { startedAt, finishedAt: new Date(startedAt.getTime() + ms) };
  };
  await w.add({ status: "succeeded", ...took(1_000) });
  await w.add({ status: "succeeded", ...took(3_000) });
  const partly = await w.add({ status: "done_with_errors", ...took(9_000) });
  const failed = await w.add({ status: "failed", ...took(9_000) });
  await w.add({ status: "running", startedAt: new Date() });
  await w.add({ status: "stopped" });
  // Events that never ran are no runs.
  await w.add({ status: "kept", keptBecause: "failures" });
  await w.add({ status: "stopped", keptBecause: "failures" });
  const old = await w.add({
    status: "failed",
    createdAt: minutesAgo(31 * 24 * 60),
  });
  const error = { kind: "permanent", message: "No" };
  await w.addStep(partly.id, { status: "succeeded", error });
  // An item that failed does not count again.
  await w.addStep(partly.id, { itemIndex: 0, error });
  await w.addStep(failed.id, { error });
  await w.addStep(old.id, { error });

  expect(await runStats(t.database(), { ...w, days: 30 })).toEqual({
    total: 6,
    succeeded: 2,
    doneWithErrors: 1,
    failed: 1,
    running: 1,
    averageMs: 2_000,
    failing: [{ stepName: "send", workflowName: "Test", runs: 2 }],
  });
});

test("the bell has what needs attention, once each", async () => {
  const w = await setUp();
  const { workspaceId, workflowId } = w;
  const notices = () => listNotices(t.database(), { workspaceId });
  await w.add({ status: "succeeded" });
  await w.add({ status: "failed", createdAt: minutesAgo(8 * 24 * 60) });
  expect(await notices()).toEqual([]);

  const failed = await w.add({ status: "failed", createdAt: minutesAgo(2) });
  await w.addStep(failed.id, { error: { kind: "permanent", message: "No" } });
  const paused = await w.add({ status: "paused", createdAt: minutesAgo(1) });
  await w.addStep(paused.id, {
    itemIndex: 0,
    status: "waiting",
    error: { kind: "unknown", message: "No answer" },
  });
  await t.database().workflow.update({
    where: { id: workflowId },
    data: { pausedAt: new Date(), pauseReason: "failures" },
  });
  const connection = await t.database().connection.create({
    data: {
      workspaceId,
      app: "example",
      name: "Example",
      encryptedData: Buffer.from(""),
      lockedKey: Buffer.from(""),
      masterKeyVersion: "1",
    },
  });
  const check = await t.database().check.create({
    data: {
      workspaceId,
      connectionId: connection.id,
      resource: "example:sheet",
      failures: 1,
      error: { kind: "permanent", message: "The sheet is gone" },
    },
  });
  // Two triggers of the workflow watch the same sheet.
  for (const startNode of ["one", "two"]) {
    await t.database().trigger.create({
      data: {
        workspaceId,
        workflowId,
        type: "test",
        version: 1,
        settings: {},
        startNode,
        checkId: check.id,
      },
    });
  }
  const now = new Date();
  await t.database().usage.create({
    data: {
      workspaceId,
      month: new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth())),
      runs: limits.runsPerMonth.basic,
    },
  });

  const found = await notices();
  expect(found).toMatchObject([
    { kind: "run-paused", runId: paused.id, error: "No answer" },
    { kind: "limit-reached", runsPerMonth: limits.runsPerMonth.basic },
    { kind: "workflow-paused", workflowId },
    { kind: "check-failed", workflowId, error: "The sheet is gone" },
    { kind: "run-failed", runId: failed.id, error: "No" },
  ]);
  expect(new Set(found.map(({ id }) => id)).size).toBe(5);
  // Another workspace hears of none of it.
  const other = await t.workspace();
  expect(await listNotices(t.database(), { workspaceId: other })).toEqual([]);

  // An error without failures is a problem of a look that worked.
  await t.database().check.update({
    where: { id: check.id },
    data: { failures: 0 },
  });
  expect((await notices())[3]).toMatchObject({ kind: "check-problem" });
});

test("neither newer failures nor its age hide a run that waits", async () => {
  const w = await setUp();
  const { id } = await w.add({
    status: "paused",
    createdAt: minutesAgo(30 * 24 * 60),
  });
  for (let at = 0; at < 12; at += 1) await w.add({ status: "failed" });
  const notices = await listNotices(t.database(), w);
  expect(notices).toHaveLength(11);
  expect(notices[0]).toMatchObject({ kind: "run-paused", runId: id });
});

test("the bell names steps as people know them", async () => {
  const workspaceId = await t.workspace();
  const workflow = await publishReal(
    t.database(),
    workspaceId,
    [post("bank")],
    ["order > bank"],
  );
  for (const status of ["failed", "paused"] as const) {
    const { id: runId } = await t.database().run.create({
      data: { ...workflow, triggerData: [], status },
    });
    await t.database().runStep.create({
      data: {
        workspaceId,
        runId,
        nodeId: "bank",
        itemIndex: 0,
        status: status === "failed" ? "failed" : "waiting",
        error: { kind: "unknown", message: "This needs “body” of “bank”" },
      },
    });
  }
  const error = "This needs “body” of “Step_bank”";
  expect(await listNotices(t.database(), { workspaceId })).toMatchObject([
    { kind: "run-paused", error },
    { kind: "run-failed", error },
  ]);
});

test("a workspace finds nothing of another one", async () => {
  const w = await setUp();
  const { id: runId } = await w.add({ status: "failed" });
  await w.addStep(runId, {});
  const { workflowId } = w;
  const database = t.database();
  const read = async (workspaceId: string) => ({
    list: (await listRuns(database, { workspaceId, ...all })).runs.length,
    ofWorkflow: (await listRuns(database, { workspaceId, ...all, workflowId }))
      .runs.length,
    names: (await listWorkflowNames(database, { workspaceId })).length,
    counted: (await runStats(database, { workspaceId, days: 30 })).total,
    failing: (await runStats(database, { workspaceId, days: 30 })).failing
      .length,
    run: (await readRunProgress(database, { workspaceId, runId }))?.id ?? null,
    latest:
      (await readRunProgress(database, { workspaceId, workflowId }))?.id ??
      null,
    glances: (
      await glanceAtRuns(database, [
        { workspaceId, runId },
        { workspaceId, workflowId },
      ])
    ).map((glance) => glance?.id ?? null),
    trail: (await readRunTrail(database, { workspaceId, runId })) !== null,
  });
  expect(await read(w.workspaceId)).toEqual({
    list: 1,
    ofWorkflow: 1,
    names: 1,
    counted: 1,
    failing: 1,
    run: runId,
    latest: runId,
    glances: [runId, runId],
    trail: true,
  });
  expect(await read(await t.workspace())).toEqual({
    list: 0,
    ofWorkflow: 0,
    names: 0,
    counted: 0,
    failing: 0,
    run: null,
    latest: null,
    glances: [null, null],
    trail: false,
  });
});

test("the page stays fast with 100,000 runs", async () => {
  const w = await setUp();
  const { workspaceId, workflowId } = w;
  const database = t.database();
  // Most of the time would go into checking that the same three rows exist. This
  // database is dropped after this test.
  await database.$executeRaw`
    ALTER TABLE runs DROP CONSTRAINT runs_workspace_id_fkey,
      DROP CONSTRAINT runs_workflow_id_fkey,
      DROP CONSTRAINT runs_workflow_version_id_fkey`;
  await database.$executeRaw`
    INSERT INTO runs (workspace_id, workflow_id, workflow_version_id, start_node,
      trigger_data, status, created_at, started_at, finished_at)
    SELECT ${workspaceId}::uuid, ${workflowId}::uuid,
      ${w.workflowVersionId}::uuid, 'begin', '[{"n":1}]',
      (CASE n % 10 WHEN 0 THEN 'failed' WHEN 1 THEN 'done_with_errors'
        ELSE 'succeeded' END)::run_status,
      at, at, at + interval '2 seconds'
    FROM (SELECT n, now() - n * interval '30 seconds' AS at
      FROM generate_series(1, 100000) AS n) runs`;
  await database.$executeRaw`
    INSERT INTO run_steps
      (workspace_id, run_id, node_id, item_index, status, error)
    SELECT workspace_id, id, 'send', -1, 'failed',
      '{"kind":"permanent","message":"No"}'
    FROM runs WHERE workspace_id = ${workspaceId}::uuid
      AND status IN ('failed', 'done_with_errors')`;
  await database.$executeRawUnsafe("ANALYZE runs, run_steps");

  const timed = async (work: () => Promise<unknown>) => {
    const from = performance.now();
    await work();
    return Math.round(performance.now() - from);
  };
  const list = (options: Partial<Parameters<typeof listRuns>[1]>) => () =>
    listRuns(database, { workspaceId, ...all, ...options });
  const took = {
    list: await timed(list({})),
    failed: await timed(list({ status: "failed" })),
    ofWorkflow: await timed(list({ workflowId })),
    lastPage: await timed(list({ page: 20_000 })),
    numbers: await timed(() => runStats(database, { workspaceId, days: 30 })),
    bell: await timed(() => listNotices(database, { workspaceId })),
    latest: await timed(() =>
      readRunProgress(database, { workspaceId, workflowId }),
    ),
  };
  console.log("Milliseconds with 100,000 runs:", took);
  for (const [name, ms] of Object.entries(took)) {
    expect(ms, name).toBeLessThan(1_000);
  }
}, 30_000);
