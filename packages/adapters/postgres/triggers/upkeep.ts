import type { Health, TriggerStore } from "@z8x/core/contracts";
import { limits } from "@z8x/core/limits";
import type { Database } from "../client";
import { mayGoOn } from "../stopped";

export function upkeepQueries(
  database: Database,
): Pick<TriggerStore, "workerAlive" | "removeOld" | "health"> {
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
