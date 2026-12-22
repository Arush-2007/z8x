import { limits } from "@z8x/core/limits";
import { WORK_CHANNEL } from "./channels";
import type { Database } from "./client";
import { Prisma } from "./generated/client";
import { RUN_CHANNEL } from "./runs/channel";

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
  const month = sql`date_trunc('month', now() AT TIME ZONE 'UTC')::date`;
  const adding = database.$queryRaw<{ runId: string | null }[]>`
    WITH wanted AS (
      SELECT w.id AS workflow_id, s.id AS workspace_id, coalesce(
        (${JSON.stringify(limits.runsPerMonth)}::jsonb ->> s.plan)::int,
        ${limits.runsPerMonth.basic}::int
      ) AS per_month
      FROM workflows w JOIN workspaces s ON s.id = w.workspace_id
      WHERE w.id = ${idOf(run.workflowId)}::uuid
        AND w.workspace_id = ${run.workspaceId}::uuid
    ),
    -- The lock makes runs that are added together count one after another.
    used AS (
      SELECT runs FROM usage
      WHERE month = ${month} AND workspace_id = ${run.workspaceId}::uuid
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
      SELECT workspace_id, ${month}, 1 FROM added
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
): Promise<StartAnswer | { result: "part-of-a-split" } | null> {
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
      },
    }));
  if (!old) return null;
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

/**
 * Asks a run to stop. A worker that has the run stops it after the step it is
 * working on: `stopping`. But if that step ends with an expired sign-in, or nobody
 * knows whether it was sent, the run is paused instead, and has to be stopped once
 * more. A run that no worker has ends at once: `stopped`. It
 * might wait for days, or for a person, so nobody else would end it. `over` means
 * that it had ended already. Null if the workspace has no such run.
 */
export async function stopRun(
  database: Database,
  { workspaceId, runId }: { workspaceId: string; runId: string },
): Promise<"stopping" | "stopped" | "over" | null> {
  const isThisRun = sql`(
    r.id = ${idOf(runId)}::uuid AND r.workspace_id = ${workspaceId}::uuid)`;
  const isHeld = sql`(r.status = 'running' AND r.claim_expires_at >= now())`;
  // If a worker takes the run at this moment, Postgres looks at the row again.
  const [answer] = await database.$queryRaw<{ status: string | null }[]>`
    WITH asked AS (
      UPDATE runs r SET
        stop_requested = true,
        status = CASE WHEN ${isHeld} THEN r.status ELSE 'stopped' END,
        finished_at = CASE WHEN ${isHeld} THEN NULL ELSE now() END,
        claimed_by = CASE WHEN ${isHeld} THEN r.claimed_by END,
        claim_expires_at = CASE WHEN ${isHeld} THEN r.claim_expires_at END
      WHERE ${isThisRun} AND r.status IN ('queued', 'running', 'waiting', 'paused')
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
