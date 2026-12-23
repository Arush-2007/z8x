import { WORK_CHANNEL } from "./channels";
import type { Database } from "./client";
import { Prisma } from "./generated/client";
import { runsPerMonth, thisMonth } from "./month";
import { RUN_CHANNEL } from "./runs/channel";
import { hasWorker } from "./stopped";

const { sql } = Prisma;

/** An id from a web address may be any text. One that cannot exist finds nothing. */
export const idOf = (text: string): string | null =>
  /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(text) ? text : null;

export type StartAnswer =
  | { result: "started"; runId: string }
  /** The workspace has used up its runs of this month. */
  | { result: "limit-reached" };

/**
 * Adds a run that a person asked for. It counts for the limit per month as any
 * other run does, and the worker is woken in the same statement. Null if the
 * workspace has no such workflow.
 */
export async function addRunByHand(
  database: Database,
  run: {
    workspaceId: string;
    workflowId: string;
    versionId: string;
    startNode: string;
    triggerData: Prisma.Sql;
  },
): Promise<StartAnswer | null> {
  const adding = database.$queryRaw<{ runId: string | null }[]>`
    WITH wanted AS (
      SELECT w.id AS workflow_id, s.id AS workspace_id,
        ${runsPerMonth} AS per_month
      FROM workflows w JOIN workspaces s ON s.id = w.workspace_id
      WHERE w.id = ${idOf(run.workflowId)}::uuid
        AND w.workspace_id = ${run.workspaceId}::uuid
    ),
    -- The lock makes runs that are added together count one after another.
    used AS (
      SELECT runs FROM usage
      WHERE month = ${thisMonth} AND workspace_id = ${run.workspaceId}::uuid
      FOR UPDATE
    ),
    added AS (
      INSERT INTO runs (workspace_id, workflow_id, workflow_version_id,
        start_node, trigger_data)
      SELECT workspace_id, workflow_id, ${run.versionId}::uuid,
        ${run.startNode}, ${run.triggerData}
      FROM wanted
      WHERE coalesce((SELECT runs FROM used), 0) < per_month
      RETURNING id, workspace_id
    ),
    counted AS (
      INSERT INTO usage (workspace_id, month, runs)
      SELECT workspace_id, ${thisMonth}, 1 FROM added
      ON CONFLICT (workspace_id, month) DO UPDATE SET runs = usage.runs + 1
    ),
    woken AS (SELECT pg_notify(${WORK_CHANNEL}, '') FROM added)
    SELECT (SELECT id::text FROM added) AS "runId",
      (SELECT count(*)::int FROM woken) AS woken
    FROM wanted`;
  const [answer] = await adding.catch((error: unknown) => {
    if (isDeletedMeanwhile(error)) return [];
    throw error;
  });
  if (!answer) return null;
  return answer.runId === null
    ? { result: "limit-reached" }
    : { result: "started", runId: answer.runId };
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
  { workspaceId, runId }: { workspaceId: string; runId: string },
): Promise<
  StartAnswer | { result: "part-of-a-split" } | { result: "kept" } | null
> {
  const id = idOf(runId);
  const old =
    id &&
    (await database.run.findFirst({
      where: { id, workspaceId },
      select: {
        workflowId: true,
        workflowVersionId: true,
        startNode: true,
        parentRunId: true,
        status: true,
      },
    }));
  if (!old) return null;
  // The event itself still waits to be started. Otherwise it would run twice.
  if (old.status === "kept") return { result: "kept" };
  // It continues in the middle of its parent, whose results it needs.
  if (old.parentRunId) return { result: "part-of-a-split" };
  return addRunByHand(database, {
    workspaceId,
    workflowId: old.workflowId,
    versionId: old.workflowVersionId,
    startNode: old.startNode,
    triggerData: sql`(SELECT trigger_data FROM runs
      WHERE id = ${id}::uuid AND workspace_id = ${workspaceId}::uuid)`,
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
 * Asks a run to stop. A worker that has the run stops it after the step it is
 * working on: `stopping`. A run that no worker has ends at once: `stopped`. It
 * might wait for days, or for a person, so nobody else would end it. `over` means
 * that it had ended already. Null if the workspace has no such run.
 */
export async function stopRun(
  database: Database,
  { workspaceId, runId }: { workspaceId: string; runId: string },
): Promise<"stopping" | "stopped" | "over" | null> {
  const isThisRun = sql`(
    r.id = ${idOf(runId)}::uuid AND r.workspace_id = ${workspaceId}::uuid)`;
  // If a worker takes the run at this moment, Postgres looks at the row again.
  const [answer] = await database.$queryRaw<{ status: string | null }[]>`
    WITH asked AS (
      UPDATE runs r SET
        ${stopNow}
      WHERE ${isThisRun} AND ${isOpen}
      RETURNING r.id, r.status
    ),
    told AS (SELECT pg_notify(${RUN_CHANNEL}, id::text) FROM asked)
    SELECT (SELECT status::text FROM asked) AS status,
      (SELECT count(*)::int FROM told) AS told
    FROM runs r WHERE ${isThisRun}`;
  if (!answer) return null;
  if (answer.status === null) return "over";
  return answer.status === "running" ? "stopping" : "stopped";
}
