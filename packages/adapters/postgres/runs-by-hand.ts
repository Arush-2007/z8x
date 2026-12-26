import { limits, type Plan } from "@z8x/core/limits";
import type { NodeList } from "@z8x/core/node-format";
import { WORK_CHANNEL } from "./channels";
import type { Database } from "./client";
import { Prisma } from "./generated/client";
import { hasStepOf } from "./has-step";
import { longAgo } from "./long-ago";
import { runsPerMonth, thisMonth } from "./month";
import { RUN_CHANNEL } from "./runs/channel";
import { hasWorker } from "./stopped";

const { sql } = Prisma;

/** An id from a web address may be any text. One that cannot exist finds nothing. */
export const idOf = (text: string): string | null =>
  /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(text) ? text : null;

export type StartAnswer =
  | { result: "started"; runId: string }
  /** The workspace has used up its runs of this month, or its test runs. */
  | { result: "limit-reached" | "test-limit-reached" }
  /** A test run is never held, so without a plan it does not start at all. */
  | { result: "plan-ended" }
  /** A test run with a step that the workspace's plan does not have. */
  | { result: "not-in-plan" }
  /** Its workflow was closed for good. */
  | { result: "closed" };

const PLANS_WITHOUT_AI = (Object.keys(limits.hasAiSteps) as Plan[]).filter(
  (plan) => !limits.hasAiSteps[plan],
);

/**
 * Adds a run that a person asked for. It counts for the limit per month as any
 * other run does, and a test run, which is one with a private version, for a limit
 * of its own. The worker is woken in the same statement. Null if the workspace has
 * no such workflow or version.
 */
export async function addRunByHand(
  database: Database,
  run: {
    workspaceId: string;
    workflowId: string;
    versionId: string;
    startNode: string;
    triggerData: Prisma.Sql;
    nodes: NodeList;
    /** The first run of the same event, if this one does it again. */
    repeatOf?: string;
  },
): Promise<StartAnswer | null> {
  const aiNodes = run.nodes.all.filter(({ usesAi }) => usesAi);
  const adding = database.$queryRaw<
    {
      runId: string | null;
      isTest: boolean;
      hasEnded: boolean;
      isBeyondPlan: boolean;
      isClosed: boolean;
    }[]
  >`
    WITH wanted AS (
      SELECT w.id AS workflow_id, s.id AS workspace_id,
        v.is_private AS is_test, w.closed_at IS NOT NULL AS is_closed,
        v.is_private AND coalesce(s.paid_until <= now(), false) AS has_ended,
        v.is_private AND s.plan = ANY(${PLANS_WITHOUT_AI}::text[])
          AND ${hasStepOf(aiNodes.map(({ type }) => type))} AS is_beyond_plan,
        CASE WHEN v.is_private THEN ${limits.testRunsPerMonth}::int
          ELSE ${runsPerMonth} END AS per_month
      FROM workflows w JOIN workspaces s ON s.id = w.workspace_id
      JOIN workflow_versions v
        ON v.workflow_id = w.id AND v.id = ${run.versionId}::uuid
      WHERE w.id = ${idOf(run.workflowId)}::uuid
        AND w.workspace_id = ${run.workspaceId}::uuid
      -- So that nobody closes the workflow before the run is there.
      FOR SHARE OF w
    ),
    -- The lock makes runs that are added together count one after another.
    used AS (
      SELECT runs, test_runs FROM usage
      WHERE month = ${thisMonth} AND workspace_id = ${run.workspaceId}::uuid
      FOR UPDATE
    ),
    added AS (
      INSERT INTO runs (workspace_id, workflow_id, workflow_version_id,
        start_node, trigger_data, repeat_of)
      SELECT workspace_id, workflow_id, ${run.versionId}::uuid,
        ${run.startNode}, ${run.triggerData}, ${run.repeatOf ?? null}::uuid
      FROM wanted
      WHERE NOT has_ended AND NOT is_beyond_plan AND NOT is_closed AND per_month > coalesce((
        SELECT CASE WHEN is_test THEN test_runs ELSE runs END FROM used), 0)
      RETURNING id, workspace_id
    ),
    counted AS (
      INSERT INTO usage (workspace_id, month, runs, test_runs)
      SELECT workspace_id, ${thisMonth},
        CASE WHEN is_test THEN 0 ELSE 1 END, CASE WHEN is_test THEN 1 ELSE 0 END
      FROM added JOIN wanted USING (workspace_id)
      ON CONFLICT (workspace_id, month) DO UPDATE SET
        runs = usage.runs + excluded.runs,
        test_runs = usage.test_runs + excluded.test_runs
    ),
    woken AS (SELECT pg_notify(${WORK_CHANNEL}, '') FROM added)
    SELECT (SELECT id::text FROM added) AS "runId",
      is_test AS "isTest", has_ended AS "hasEnded",
      is_beyond_plan AS "isBeyondPlan", is_closed AS "isClosed",
      (SELECT count(*)::int FROM woken) AS woken
    FROM wanted`;
  const [answer] = await adding.catch((error: unknown) => {
    if (isDeletedMeanwhile(error)) return [];
    throw error;
  });
  if (!answer) return null;
  const { runId, isTest, hasEnded, isBeyondPlan, isClosed } = answer;
  if (runId !== null) return { result: "started", runId };
  if (isClosed) return { result: "closed" };
  if (hasEnded) return { result: "plan-ended" };
  if (isBeyondPlan) return { result: "not-in-plan" };
  return { result: isTest ? "test-limit-reached" : "limit-reached" };
}

/** The row that the run belongs to was deleted between reading and adding. */
const isDeletedMeanwhile = (error: unknown) =>
  error instanceof Prisma.PrismaClientKnownRequestError &&
  error.message.includes("Code: `23503`");

/**
 * Starts a new run with the version and the trigger data of an old one. Null if
 * the workspace has no such run.
 */
export async function runAgain(
  database: Database,
  {
    workspaceId,
    runId,
    nodes,
  }: { workspaceId: string; runId: string; nodes: NodeList },
): Promise<
  | StartAnswer
  | { result: "part-of-a-split" }
  | { result: "kept" }
  /** It ended so long ago that it is about to be deleted. */
  | { result: "too-old" }
  | null
> {
  const id = idOf(runId);
  const [old] = await database.$queryRaw<
    {
      workflowId: string;
      versionId: string;
      startNode: string;
      parentRunId: string | null;
      repeatOf: string | null;
      status: string;
      isOld: boolean;
    }[]
  >`
    SELECT workflow_id::text AS "workflowId",
      workflow_version_id::text AS "versionId", start_node AS "startNode",
      parent_run_id::text AS "parentRunId", repeat_of::text AS "repeatOf",
      status::text, coalesce(
        finished_at < ${longAgo(sql`runs.workspace_id`)}, false) AS "isOld"
    FROM runs WHERE id = ${id}::uuid AND workspace_id = ${workspaceId}::uuid`;
  if (!old) return null;
  // The event itself still waits to be started. Otherwise it would run twice.
  if (old.status === "kept") return { result: "kept" };
  // It continues in the middle of its parent, whose results it needs.
  if (old.parentRunId) return { result: "part-of-a-split" };
  // Without this one, the new run would skip the items that this one has seen.
  if (old.isOld) return { result: "too-old" };
  return addRunByHand(database, {
    workspaceId,
    workflowId: old.workflowId,
    versionId: old.versionId,
    startNode: old.startNode,
    triggerData: sql`(SELECT trigger_data FROM runs
      WHERE id = ${id}::uuid AND workspace_id = ${workspaceId}::uuid)`,
    repeatOf: old.repeatOf ?? runId,
    nodes,
  });
}

/** The run `r` has not ended. An event that was kept is no run yet. */
export const isOpen = sql`(
  r.status IN ('queued', 'running', 'waiting', 'paused'))`;

/** What stopping changes in a run `r`: see `stopRun`. */
export const stopNow = sql`
  stop_requested = true,
  status = CASE WHEN ${hasWorker} THEN r.status ELSE 'stopped' END,
  finished_at = CASE WHEN ${hasWorker} THEN NULL ELSE now() END,
  claimed_by = CASE WHEN ${hasWorker} THEN r.claimed_by END,
  claim_expires_at = CASE WHEN ${hasWorker} THEN r.claim_expires_at END`;

/**
 * Stops the open runs among `chosen`, a query that gives ids. A run that splits
 * at the same moment ends before it can be stopped, and only then are there runs
 * to stop. So it looks again until a look finds none that nobody has stopped.
 */
export async function stopAll(
  database: Pick<Database, "$queryRaw">,
  chosen: Prisma.Sql,
): Promise<{ isAny: boolean; stopped: number; stopping: number }> {
  const asked = new Map<string, string>();
  for (;;) {
    // If a worker takes a run at this moment, Postgres looks at the row again.
    const [look] = await database.$queryRaw<
      {
        chosen: number;
        missed: number;
        asked: { id: string; status: string }[];
      }[]
    >`
      WITH chosen AS (${chosen}),
      -- By id, as everything that changes several runs at once.
      open AS (
        SELECT r.id FROM runs r
        WHERE r.id IN (SELECT id FROM chosen) AND ${isOpen}
        ORDER BY r.id FOR UPDATE
      ),
      asked AS (
        UPDATE runs r SET ${stopNow} FROM open
        WHERE r.id = open.id AND ${isOpen}
        RETURNING r.id, r.status
      ),
      told AS (SELECT pg_notify(${RUN_CHANNEL}, id::text) FROM asked)
      SELECT (SELECT count(*)::int FROM chosen) AS chosen,
        (SELECT count(*)::int FROM runs r
          WHERE r.id IN (SELECT id FROM chosen) AND ${isOpen}
            AND NOT r.stop_requested) AS missed,
        coalesce((SELECT jsonb_agg(jsonb_build_object(
          'id', id, 'status', status)) FROM asked), '[]') AS asked,
        (SELECT count(*)::int FROM told) AS told`;
    if (!look) throw new Error("Stopping runs gave no answer");
    for (const { id, status } of look.asked) asked.set(id, status);
    // This is what was there before the look, so one more has to find nothing.
    if (look.missed > 0) continue;
    const isStopping = (status: string) => status === "running";
    const stopping = [...asked.values()].filter(isStopping).length;
    return {
      isAny: look.chosen > 0,
      stopped: asked.size - stopping,
      stopping,
    };
  }
}

/**
 * Asks a run to stop, and the runs that a split made from it. A worker that has
 * the run stops it after the step it is working on: `stopping`. A run that no
 * worker has ends at once: `stopped`. It might wait for days, or for a person, so
 * nobody else would end it. `over` means that all had ended already. Null if the
 * workspace has no such run.
 */
export async function stopRun(
  database: Database,
  { workspaceId, runId }: { workspaceId: string; runId: string },
): Promise<"stopping" | "stopped" | "over" | null> {
  const { isAny, stopped, stopping } = await stopAll(
    database,
    withItsParts(sql`
      r.id = ${idOf(runId)}::uuid AND r.workspace_id = ${workspaceId}::uuid`),
  );
  if (!isAny) return null;
  if (stopping > 0) return "stopping";
  return stopped > 0 ? "stopped" : "over";
}

/** The ids of the runs that `isWanted`, and of all that splits made from them. */
export const withItsParts = (isWanted: Prisma.Sql) => sql`
  WITH RECURSIVE family AS (
    SELECT r.id, r.workspace_id FROM runs r WHERE ${isWanted}
    UNION ALL
    SELECT r.id, r.workspace_id FROM family JOIN runs r
      ON r.parent_run_id = family.id AND r.workspace_id = family.workspace_id
  )
  SELECT id FROM family`;
