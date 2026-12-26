import { limits } from "@z8x/core/limits";
import { WORK_CHANNEL } from "../channels";
import { Prisma } from "../generated/client";
import { runsPerMonth, thisMonth } from "../month";
import { stoppedBecause } from "../stopped";

/**
 * Whether the events of a workflow `w` in a workspace `s` count. They are ignored
 * only while a person has closed or paused it. If it is stopped for another reason,
 * they are kept.
 */
export const isListening = Prisma.sql`(
  w.active_version_id IS NOT NULL
  AND coalesce(${stoppedBecause}, '') NOT IN ('closed', 'person'))`;

/** How `jsonb_to_record` reads a `WantedRun`. */
export const wantedRun = Prisma.sql`(
  "triggerId" uuid, items jsonb, "duplicateKey" text, depth int)`;

/**
 * The part of a statement that adds runs. Put it after a `wanted` query with the
 * columns of `wantedRun`. It counts the runs for the limit per month and wakes
 * the run loop, so one statement does all of it or nothing.
 *
 * A run that may not start now, because its workflow is stopped or the month is
 * used up, is either kept for a person to start later, or skipped. A kept one is
 * not counted before it is started.
 *
 * Afterwards `allowed` holds the runs that no limit refused, and `added` the ones
 * that were new. The statement must read `woken`, or Postgres skips it.
 */
export const addRuns = (whenStopped: "keep" | "skip") => Prisma.sql`
  candidates AS (
    SELECT t.workspace_id, t.workflow_id, w.active_version_id, t.start_node,
      x.items, x."duplicateKey", x.depth, ${stoppedBecause} AS stopped,
      ${runsPerMonth} AS per_month
    FROM wanted x
    JOIN triggers t ON t.id = x."triggerId"
    JOIN workflows w ON w.id = t.workflow_id
    JOIN workspaces s ON s.id = t.workspace_id
    WHERE ${isListening}
  ),
  -- The lock makes runs that are added together count one after another.
  used AS (
    SELECT workspace_id, runs FROM usage
    WHERE month = ${thisMonth}
      AND workspace_id IN (SELECT workspace_id FROM candidates)
    ORDER BY workspace_id
    FOR UPDATE
  ),
  judged AS (
    SELECT c.*, coalesce(c.stopped, CASE
      WHEN coalesce(u.runs, 0) + row_number() OVER (
        PARTITION BY c.workspace_id, c.stopped IS NULL) > c.per_month
      THEN 'limit' END) AS kept_because
    FROM candidates c LEFT JOIN used u USING (workspace_id)
  ),
  allowed AS (
    SELECT * FROM judged j
    WHERE j.kept_because IS NULL OR (${whenStopped === "keep"} AND (
      SELECT count(*) FROM runs k
      WHERE k.workspace_id = j.workspace_id AND k.status = 'kept'
        AND k.workflow_id = j.workflow_id
    ) < ${limits.keptEventsPerWorkflow})
  ),
  added AS (
    INSERT INTO runs (workspace_id, workflow_id, workflow_version_id,
      start_node, trigger_data, duplicate_key, depth, status, kept_because)
    SELECT workspace_id, workflow_id, active_version_id,
      start_node, items, "duplicateKey", depth,
      CASE WHEN kept_because IS NULL THEN 'queued' ELSE 'kept' END::run_status,
      kept_because
    FROM allowed
    ON CONFLICT (workflow_id, duplicate_key) DO NOTHING
    RETURNING workspace_id, status
  ),
  counted AS (
    INSERT INTO usage (workspace_id, month, runs)
    SELECT workspace_id, ${thisMonth}, count(*) FROM added
    WHERE status = 'queued'
    GROUP BY workspace_id ORDER BY workspace_id
    ON CONFLICT (workspace_id, month)
      DO UPDATE SET runs = usage.runs + excluded.runs
  ),
  woken AS (
    SELECT pg_notify(${WORK_CHANNEL}, '') FROM added
    WHERE status = 'queued' LIMIT 1
  )`;
