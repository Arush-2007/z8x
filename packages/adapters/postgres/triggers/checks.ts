import type {
  CheckClaim,
  ClaimedCheck,
  OwnChange,
  TriggerStore,
} from "@z8x/core/contracts";
import { limits } from "@z8x/core/limits";
import type { Database } from "../client";
import { Prisma } from "../generated/client";
import { addRuns, isListening, wantedRun } from "./add-runs";
import { jsonFor } from "./json";

/** Any number, the same in every worker. */
const CLAIM_LOCK = 7_028_214;

/**
 * The triggers of a check `c` whose events are started or kept. After the plan
 * has ended, it goes on looking for as long as events are kept.
 */
const watchers = Prisma.sql`
  FROM triggers t
  JOIN workflows w ON w.id = t.workflow_id
  JOIN workspaces s ON s.id = t.workspace_id
  WHERE t.check_id = c.id AND ${isListening}
    AND (s.paid_until IS NULL OR s.paid_until
      > now() - ${limits.daysEventsAreKept}::int * interval '1 day')`;

const isDue = Prisma.sql`(
  c.next_check_at <= now()
  AND (c.claim_expires_at IS NULL OR c.claim_expires_at <= now()))`;

const isHeld = (claim: CheckClaim) => Prisma.sql`(
  id = ${claim.checkId}::uuid AND workspace_id = ${claim.workspaceId}::uuid
  AND claimed_by = ${claim.workerId}
  AND claim_expires_at = ${claim.expiresAt.toISOString()}::timestamptz)`;

const inMs = (ms: number) =>
  Prisma.sql`now() + ${Math.round(ms)}::bigint * interval '1 millisecond'`;

/** Keeps a time that publishing has set since the check was claimed. */
const nextCheck = (claim: CheckClaim, ms: number) => Prisma.sql`
  CASE WHEN next_check_at >= ${claim.claimedAt}
    THEN next_check_at ELSE ${inMs(ms)} END`;

export function checkQueries(
  database: Database,
): Pick<
  TriggerStore,
  "claimChecks" | "ownChanges" | "saveCheck" | "failCheck" | "releaseChecks"
> {
  return {
    async claimChecks({ workerId, atMost, atMostPerConnection, claimForMs }) {
      const [, , claimed] = await database.$transaction([
        // One worker claims at a time, so two cannot both count the same free
        // place of a connection.
        database.$executeRaw`SELECT pg_advisory_xact_lock(${CLAIM_LOCK})`,
        database.$executeRaw`
          UPDATE checks SET snapshot = NULL, looked_at = NULL,
            next_check_at = ${inMs(limits.minutesBetweenChecks.paid * 60_000)}
          WHERE id IN (
            SELECT c.id FROM checks c
            WHERE ${isDue} AND NOT EXISTS (SELECT 1 ${watchers})
            FOR UPDATE SKIP LOCKED)`,
        database.$queryRaw<ClaimedCheck[]>`
          WITH due AS (
            SELECT c.id, c.connection_id, row_number() OVER (
              PARTITION BY c.connection_id ORDER BY c.next_check_at) AS place
            FROM checks c
            WHERE ${isDue} AND EXISTS (SELECT 1 ${watchers})
          ),
          busy AS (
            SELECT connection_id, count(*) AS checks FROM checks
            WHERE claim_expires_at > now()
              AND connection_id IN (SELECT connection_id FROM due)
            GROUP BY connection_id
          ),
          free AS (
            SELECT c.id FROM checks c
            JOIN due ON due.id = c.id
            LEFT JOIN busy ON busy.connection_id = c.connection_id
            WHERE ${isDue}
              AND due.place + coalesce(busy.checks, 0) <= ${atMostPerConnection}
            ORDER BY c.next_check_at
            LIMIT ${atMost}
            FOR UPDATE OF c SKIP LOCKED
          ),
          claimed AS (
            UPDATE checks c SET claimed_by = ${workerId},
              claim_expires_at = ${inMs(claimForMs)}
            FROM free WHERE c.id = free.id
            RETURNING c.*
          )
          SELECT c.id AS "checkId", c.workspace_id AS "workspaceId",
            c.claimed_by AS "workerId", c.claim_expires_at AS "expiresAt",
            c.connection_id AS "connectionId", c.resource, c.snapshot,
            c.looked_at AS "lookedAt", now() AS "claimedAt", c.failures,
            owner.plan,
            (SELECT jsonb_agg(jsonb_build_object(
              'id', t.id, 'workspaceId', t.workspace_id,
              'workflowId', t.workflow_id, 'type', t.type,
              'version', t.version, 'settings', t.settings) ORDER BY t.id)
              ${watchers}) AS watchers
          FROM claimed c JOIN workspaces owner ON owner.id = c.workspace_id`,
      ]);
      return claimed;
    },

    ownChanges: ({ workspaceId, resource, places, since }) =>
      database.$queryRaw<OwnChange[]>`
        SELECT workflow_id AS "workflowId", place, value, depth
        FROM own_changes
        WHERE workspace_id = ${workspaceId}::uuid AND resource = ${resource}
          AND place = ANY(${places}) AND created_at >= ${since}`,

    async saveCheck(claim, { snapshot, nextCheckInMs, runs, stoppedLoops }) {
      const [answer] = await database.$queryRaw<{ held: boolean }[]>`
        WITH held AS (
          UPDATE checks SET
            snapshot = CASE WHEN ${snapshot !== undefined}
              THEN ${jsonFor(snapshot ?? null)}::jsonb ELSE snapshot END,
            looked_at = ${claim.claimedAt},
            next_check_at = ${nextCheck(claim, nextCheckInMs)},
            failures = 0, error = NULL, told_at = NULL,
            claimed_by = NULL, claim_expires_at = NULL
          WHERE ${isHeld(claim)}
          RETURNING id
        ),
        stopped AS (
          UPDATE triggers t SET loop_stopped_at = now() FROM held
          WHERE t.check_id = held.id AND t.id::text = ANY(${stoppedLoops})
        ),
        wanted AS (
          SELECT x.* FROM held,
            jsonb_to_recordset(${jsonFor(runs)}::jsonb) AS x ${wantedRun}
        ),
        ${addRuns("keep")}
        SELECT EXISTS (SELECT 1 FROM held) AS held,
          (SELECT count(*)::int FROM woken) AS woken`;
      return answer?.held ?? false;
    },

    async failCheck(claim, { error, nextCheckInMs }) {
      await database.$executeRaw`
        UPDATE checks SET error = ${jsonFor(error)}::jsonb,
          failures = failures + 1,
          next_check_at = ${nextCheck(claim, nextCheckInMs)},
          claimed_by = NULL, claim_expires_at = NULL
        WHERE ${isHeld(claim)}`;
    },

    async releaseChecks(claims) {
      if (claims.length === 0) return;
      await database.$executeRaw`
        UPDATE checks SET claimed_by = NULL, claim_expires_at = NULL
        WHERE ${Prisma.join(claims.map(isHeld), " OR ")}`;
    },
  };
}
