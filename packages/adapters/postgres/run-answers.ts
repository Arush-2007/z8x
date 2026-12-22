import { ANSWER_LOST, type SavedOutput } from "@z8x/core/contracts";
import { WORK_CHANNEL } from "./channels";
import type { Database } from "./client";
import { Prisma } from "./generated/client";
import { isUnsure } from "./run-history";
import { arrivedAt, type RunScope, readRunTrail } from "./run-steps";
import { RUN_CHANNEL } from "./runs/channel";
import { idOf } from "./runs-by-hand";

const { sql } = Prisma;

/** What a person says about something that was sent, perhaps. */
export type UnsureAnswer = "arrived" | "send-again" | "go-on-without";

/**
 * `answered`: others still wait for an answer. `goes-on`: this was the last one,
 * so the run is back in the queue. `too-late`: somebody else answered first, or
 * the run is no longer paused.
 */
export type AnswerResult = "answered" | "goes-on" | "too-late";

/** Null if the workspace has no such run. */
export async function answerUnsure(
  database: Database,
  {
    stepId,
    itemIndex,
    answer,
    ...scope
  }: RunScope & { stepId: string; itemIndex: number; answer: UnsureAnswer },
): Promise<AnswerResult | null> {
  // While the run is paused, the steps before this one cannot change any more.
  const trail = await readRunTrail(database, scope);
  if (!trail) return null;
  const origin = arrivedAt(trail, stepId)[itemIndex];
  if (!origin) return "too-late";
  return answerWith(
    database,
    scope,
    sql`f.node_id = ${stepId} AND f.item_index = ${itemIndex}`,
    changeFor(answer, origin),
  );
}

function changeFor(
  answer: UnsureAnswer,
  origin: readonly [string, number],
): Prisma.Sql {
  switch (answer) {
    case "arrived": {
      const output: SavedOutput = {
        kind: "full",
        items: [{ [ANSWER_LOST]: true }],
      };
      // Without its origins, no later step would run for this item.
      return sql`status = 'succeeded', error = NULL, finished_at = now(),
        output = ${JSON.stringify(output)}::jsonb,
        item_origins = ${JSON.stringify([[origin]])}::jsonb,
        item_branches = '[null]'`;
    }
    case "send-again":
      // The engine sends whatever still waits.
      return sql`error = NULL`;
    case "go-on-without": {
      const message = "A person said that this did not arrive";
      return sql`status = 'failed', finished_at = now(),
        error = ${JSON.stringify({ kind: "permanent", message })}::jsonb`;
    }
  }
}

/**
 * Changes one row and lets the run go on after the last answer, in one
 * statement. The locks make two people who answer together count one after the
 * other. Otherwise each would leave the last answer to the other one.
 */
async function answerWith(
  database: Database,
  scope: RunScope,
  isThisItem: Prisma.Sql,
  change: Prisma.Sql,
): Promise<AnswerResult> {
  const [answer] = await database.$queryRaw<
    { answered: boolean; goesOn: boolean }[]
  >`
    WITH open AS (
      SELECT f.node_id, f.item_index FROM runs r
      JOIN run_steps f ON f.run_id = r.id AND f.workspace_id = r.workspace_id
      WHERE ${isPaused(scope)} AND ${isUnsure}
      ORDER BY f.node_id, f.item_index
      FOR UPDATE
    ),
    answered AS (
      UPDATE run_steps f SET ${change} FROM open
      WHERE f.run_id = ${idOf(scope.runId)}::uuid
        AND f.workspace_id = ${scope.workspaceId}::uuid
        AND f.node_id = open.node_id AND f.item_index = open.item_index
        AND ${isThisItem}
      RETURNING f.run_id
    ),
    resumed AS (
      UPDATE runs r SET status = 'queued', wake_at = now()
      WHERE ${isPaused(scope)} AND EXISTS (SELECT 1 FROM answered)
        AND (SELECT count(*) FROM open) = 1
      RETURNING r.id
    ),
    woken AS (SELECT pg_notify(${WORK_CHANNEL}, '') FROM resumed),
    told AS (SELECT pg_notify(${RUN_CHANNEL}, run_id::text) FROM answered)
    SELECT EXISTS (SELECT 1 FROM answered) AS answered,
      EXISTS (SELECT 1 FROM resumed) AS "goesOn",
      (SELECT count(*)::int FROM woken) AS woken,
      (SELECT count(*)::int FROM told) AS told`;
  if (!answer?.answered) return "too-late";
  return answer.goesOn ? "goes-on" : "answered";
}

/**
 * Lets a run go on that paused because a sign-in had expired. Null if the
 * workspace has no such run, `too-late` if it is not paused for that.
 */
export async function tryAgain(
  database: Database,
  scope: RunScope,
): Promise<"goes-on" | "too-late" | null> {
  const [answer] = await database.$queryRaw<{ goesOn: boolean }[]>`
    WITH resumed AS (
      UPDATE runs r SET status = 'queued', wake_at = now()
      WHERE ${isPaused(scope)} AND NOT EXISTS (
        SELECT 1 FROM run_steps f WHERE f.run_id = r.id AND ${isUnsure})
      RETURNING r.id
    ),
    woken AS (SELECT pg_notify(${WORK_CHANNEL}, '') FROM resumed),
    told AS (SELECT pg_notify(${RUN_CHANNEL}, id::text) FROM resumed)
    SELECT EXISTS (SELECT 1 FROM resumed) AS "goesOn",
      (SELECT count(*)::int FROM woken) AS woken,
      (SELECT count(*)::int FROM told) AS told
    FROM runs r WHERE ${isThisRun(scope)}`;
  if (!answer) return null;
  return answer.goesOn ? "goes-on" : "too-late";
}

const isThisRun = ({ workspaceId, runId }: RunScope) => sql`(
  r.id = ${idOf(runId)}::uuid AND r.workspace_id = ${workspaceId}::uuid)`;

const isPaused = (scope: RunScope) => sql`(
  ${isThisRun(scope)} AND r.status = 'paused')`;
