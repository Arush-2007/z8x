import type {
  DeletedRun,
  Health,
  OldRun,
  TriggerStore,
} from "@z8x/core/contracts";
import { limits } from "@z8x/core/limits";
import type { Database } from "../client";
import { Prisma } from "../generated/client";
import { isWritten } from "../history/due";
import { longAgo, roughlyLongAgo } from "../long-ago";
import { triesForgotten } from "../sign-in-tries";
import { mayGoOn } from "../stopped";

const { sql } = Prisma;

export function upkeepQueries(
  database: Database,
): Pick<
  TriggerStore,
  | "workerAlive"
  | "removeOld"
  | "oldRuns"
  | "deleteRuns"
  | "deletedRuns"
  | "forgetDeletedRuns"
  | "health"
> {
  return {
    async workerAlive(workerId) {
      await database.$executeRaw`
        INSERT INTO workers (id) VALUES (${workerId})
        ON CONFLICT (id) DO UPDATE SET last_alive_at = now()`;
    },

    async removeOld() {
      await database.$executeRaw`
        DELETE FROM workers WHERE last_alive_at < now() - interval '1 day'`;
      await database.$executeRaw`
        DELETE FROM own_changes WHERE created_at < now() - interval '1 day'`;
      await database.$executeRaw`
        DELETE FROM sign_in_tries WHERE since < ${triesForgotten}`;
      await database.$executeRaw`
        DELETE FROM runs WHERE id IN (
          SELECT id FROM runs WHERE status = 'kept' AND wake_at
            < now() - ${limits.daysEventsAreKept}::int * interval '1 day'
          FOR UPDATE SKIP LOCKED)`;
      await database.$executeRaw`
        DELETE FROM checks WHERE id IN (
          SELECT c.id FROM checks c
          WHERE NOT EXISTS (SELECT 1 FROM triggers t WHERE t.check_id = c.id)
          FOR UPDATE SKIP LOCKED)`;
    },

    // The first run of an event may be gone already, if somebody repeated it at
    // that very moment. Its repeat then counts as the first one.
    async oldRuns({ after, atMost }) {
      const look = database.$queryRaw<OldRun[]>`
        WITH RECURSIVE first AS MATERIALIZED (
          SELECT f.id, f.workspace_id, f.finished_at,
            ${isWritten(sql`f`)} AS is_written FROM runs f
          WHERE f.finished_at < ${roughlyLongAgo}
            AND f.finished_at < ${longAgo(sql`f.workspace_id`)}
            AND f.parent_run_id IS NULL
            AND (SELECT r.id FROM runs r WHERE r.id = f.repeat_of) IS NULL
            ${after ? sql`AND (f.finished_at, f.id) > (${after.finishedAt}, ${after.runId}::uuid)` : Prisma.empty}
          ORDER BY f.finished_at, f.id LIMIT ${atMost}
        ),
        family AS (
          SELECT id AS first_id, id, finished_at, is_written, 0 AS depth
          FROM first
          UNION ALL
          SELECT family.first_id, r.id, r.finished_at, r.is_written,
            family.depth + 1
          FROM family, LATERAL (
            -- Postgres would use no index for an OR of the two.
            SELECT p.id, p.finished_at, ${isWritten(sql`p`)} AS is_written
            FROM runs p WHERE p.parent_run_id = family.id
            UNION ALL
            SELECT p.id, p.finished_at, ${isWritten(sql`p`)} AS is_written
            FROM runs p WHERE p.repeat_of = family.id
          ) r
        )
        SELECT first.workspace_id::text AS "workspaceId",
          first.id::text AS "runId", first.finished_at AS "finishedAt",
          -- A run that has not ended has no date. One whose history is not
          -- written would be missing in the dashboards.
          CASE WHEN bool_and(family.is_written
              AND coalesce(
                family.finished_at < ${longAgo(sql`first.workspace_id`)}, false))
            -- A run cannot go while there are still runs that a split made of it.
            THEN array_agg(family.id::text ORDER BY family.depth DESC)
            END AS family
        FROM first JOIN family ON family.first_id = first.id
        GROUP BY first.id, first.workspace_id, first.finished_at
        ORDER BY first.finished_at, first.id`;
      // Postgres cannot tell how few runs belong together. So it would compile
      // this query first, which takes a hundred times as long as running it.
      const [, found] = await database.$transaction([
        database.$queryRaw`SELECT set_config('jit', 'off', true)`,
        look,
      ]);
      return found;
    },

    async deleteRuns(runIds) {
      // By id, as everything that changes several runs at once.
      await database.$executeRaw`
        DELETE FROM runs WHERE id IN (
          SELECT r.id FROM runs r
          WHERE r.id = ANY(${runIds}::uuid[])
          ORDER BY r.id FOR UPDATE)`;
    },

    async deletedRuns({ after, atMost }) {
      return database.$queryRaw<DeletedRun[]>`
        SELECT id::text, workspace_id::text AS "workspaceId", owner_id AS "runId"
        FROM files WHERE owner = 'run' AND delete_at <= now()
          ${after ? sql`AND id > ${after.id}::uuid` : Prisma.empty}
        ORDER BY id LIMIT ${atMost}`;
    },

    async forgetDeletedRuns(ids) {
      await database.$executeRaw`
        DELETE FROM files WHERE id IN (
          SELECT id FROM files WHERE id = ANY(${ids}::uuid[])
          ORDER BY id FOR UPDATE)`;
    },

    async health({ waitingTooLongMs }) {
      // A run may have been held back until a moment ago. So a place counts as
      // taken if a run used it at any time while this one waited too long.
      const [health] = await database.$queryRaw<Health[]>`
        WITH since AS (
          SELECT now() - ${waitingTooLongMs}::int * interval '1 millisecond' AS time
        ),
        waiting AS (
          SELECT r.workspace_id, r.workflow_id, count(*) AS runs
          FROM runs r
          JOIN workflows w ON w.id = r.workflow_id
          JOIN workspaces s ON s.id = r.workspace_id
          JOIN workflow_versions v ON v.id = r.workflow_version_id
          CROSS JOIN since
          WHERE ${mayGoOn} AND (
            (r.status IN ('queued', 'waiting') AND r.wake_at < since.time)
            OR (r.status = 'running' AND r.claim_expires_at < since.time))
          GROUP BY r.workspace_id, r.workflow_id
        ),
        taken AS MATERIALIZED (
          SELECT workspace_id, workflow_id FROM runs, since
          WHERE (status = 'running' AND claim_expires_at >= since.time)
            OR finished_at >= since.time
        ),
        workers_alive AS (
          SELECT count(*) AS count FROM workers, since
          WHERE last_alive_at >= since.time
        ),
        free AS (
          SELECT waiting.runs FROM waiting
          JOIN workflows w ON w.id = waiting.workflow_id
          WHERE (SELECT count(*) FROM taken
              WHERE taken.workflow_id = waiting.workflow_id)
              < coalesce(w.runs_at_once, ${limits.runsAtOncePerWorkflow})
            AND (SELECT count(*) FROM taken
              WHERE taken.workspace_id = waiting.workspace_id)
              < ${limits.runsAtOncePerWorkspace}
            AND (SELECT count(*) FROM taken) < ${limits.runsAtOncePerWorker}
              * greatest((SELECT count FROM workers_alive), 1)
        )
        SELECT
          (SELECT extract(epoch FROM now() - max(last_alive_at))::float8
            FROM workers) AS "secondsSinceWorkerWasAlive",
          (SELECT coalesce(sum(runs), 0)::int FROM free) AS "runsLeftWaiting"`;
      if (!health) throw new Error("The health query gave no row");
      return health;
    },
  };
}
