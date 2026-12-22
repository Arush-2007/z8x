import { limits } from "@z8x/core/limits";
import { WORK_CHANNEL } from "../channels";
import { Prisma } from "../generated/client";

/** The first day of this month in UTC, which `usage.month` holds. */
const thisMonth = Prisma.sql`date_trunc('month', now() AT TIME ZONE 'UTC')::date`;

/**
 * Whether triggers may start a workflow `w` in a workspace `s`. A workspace that
 * has never paid has no date that could pass.
 */
export const isActive = Prisma.sql`(
  w.active_version_id IS NOT NULL AND w.paused_at IS NULL
  AND (s.paid_until IS NULL OR s.paid_until > now()))`;

/** How `jsonb_to_record` reads a `WantedRun`. */
export const wantedRun = Prisma.sql`(
  "triggerId" uuid, items jsonb, "duplicateKey" text, depth int)`;

/**
 * The part of a statement that adds runs. Put it after a `wanted` query with the
 * columns of `wantedRun`. It counts the runs for the limit per month and wakes
 * the run loop, so one statement does all of it or nothing.
 *
 * Afterwards `allowed` holds the runs that no limit refused, and `added` the ones
 * that were new. The statement must read `woken`, or Postgres skips it.
 */
export const addRuns = Prisma.sql`
  candidates AS (
    SELECT t.workspace_id, t.workflow_id, w.active_version_id, t.start_node,
      x.items, x."duplicateKey", x.depth,
      row_number() OVER (PARTITION BY t.workspace_id) AS place,
      coalesce(
        (${JSON.stringify(limits.runsPerMonth)}::jsonb ->> s.plan)::int,
        ${limits.runsPerMonth.basic}::int
      ) AS per_month
    FROM wanted x
    JOIN triggers t ON t.id = x."triggerId"
    JOIN workflows w ON w.id = t.workflow_id
    JOIN workspaces s ON s.id = t.workspace_id
    WHERE ${isActive}
  ),
  -- The lock makes runs that are added together count one after another.
  used AS (
    SELECT workspace_id, runs FROM usage
    WHERE month = ${thisMonth}
      AND workspace_id IN (SELECT workspace_id FROM candidates)
    ORDER BY workspace_id
    FOR UPDATE
  ),
  allowed AS (
    SELECT c.* FROM candidates c LEFT JOIN used u USING (workspace_id)
    WHERE coalesce(u.runs, 0) + c.place <= c.per_month
  ),
  added AS (
    INSERT INTO runs (workspace_id, workflow_id, workflow_version_id,
      start_node, trigger_data, duplicate_key, depth)
    SELECT workspace_id, workflow_id, active_version_id,
      start_node, items, "duplicateKey", depth
    FROM allowed
    ON CONFLICT (workflow_id, duplicate_key) DO NOTHING
    RETURNING workspace_id
  ),
  counted AS (
    INSERT INTO usage (workspace_id, month, runs)
    SELECT workspace_id, ${thisMonth}, count(*) FROM added
    GROUP BY workspace_id ORDER BY workspace_id
    ON CONFLICT (workspace_id, month)
      DO UPDATE SET runs = usage.runs + excluded.runs
  ),
  woken AS (
    SELECT pg_notify(${WORK_CHANNEL}, '') FROM added LIMIT 1
  )`;
