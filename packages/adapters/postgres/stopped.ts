import { Prisma } from "./generated/client";

const { sql } = Prisma;

/** Why a workflow is stopped: a person or ten failures paused it, or the plan has ended. */
export type StoppedBecause = "person" | "failures" | "unpaid";

/**
 * Why a workflow `w` of a workspace `s` is stopped, as `StoppedBecause`. Null
 * while it goes on. A pause comes first, because a person can end it. A workspace
 * that has never paid has no date that could pass.
 */
export const stoppedBecause = sql`(CASE
  WHEN w.paused_at IS NOT NULL THEN
    CASE WHEN w.pause_reason IN ('failures', 'unpaid')
      THEN w.pause_reason ELSE 'person' END
  WHEN s.paid_until <= now() THEN 'unpaid' END)`;

/**
 * Whether the queue may give a run of the version `v` to a worker. A stopped
 * workflow holds its runs where they are, also the ones that have begun. A test
 * run is never held.
 */
export const mayGoOn = sql`(v.is_private OR ${stoppedBecause} IS NULL)`;

/** Whether a worker is busy with the run `r`. One whose claim ran out is gone. */
export const hasWorker = sql`(r.status = 'running'
  AND coalesce(r.claim_expires_at >= now(), false))`;

/** An event that nobody has started, or that was discarded. It never ran. */
export const isUnusedEvent = sql`(
  r.kept_because IS NOT NULL AND r.started_at IS NULL)`;
