import type { DueSchedule, TriggerStore } from "@z8x/core/contracts";
import type { Database } from "../client";
import { addRuns, wantedRun } from "./add-runs";
import { jsonFor } from "./json";

export function scheduleQueries(
  database: Database,
): Pick<TriggerStore, "dueSchedules" | "startSchedules"> {
  return {
    dueSchedules: (atMost) => database.$queryRaw<DueSchedule[]>`
      SELECT t.id, t.workspace_id AS "workspaceId",
        t.workflow_id AS "workflowId", t.type, t.version, t.settings,
        t.next_run_at AS "dueAt", s.time_zone AS "timeZone"
      FROM triggers t JOIN workspaces s ON s.id = t.workspace_id
      WHERE t.next_run_at <= now()
      ORDER BY t.next_run_at
      LIMIT ${atMost}`,

    async startSchedules(schedules) {
      await database.$queryRaw`
        WITH asked AS (
          SELECT * FROM jsonb_to_recordset(${jsonFor(schedules)}::jsonb)
            AS a ("triggerId" uuid, "dueAt" timestamptz, "timeZone" text,
              "nextRunAt" timestamptz, run jsonb)
        ),
        -- Another worker may have read the same ones. Only one still finds the
        -- old time in the row. If the time zone was changed since, the next look
        -- works out the next time again.
        mine AS (
          SELECT t.id FROM triggers t
          JOIN asked a ON a."triggerId" = t.id AND a."dueAt" = t.next_run_at
          JOIN workspaces s ON s.id = t.workspace_id
            AND s.time_zone = a."timeZone"
          FOR UPDATE OF t SKIP LOCKED FOR SHARE OF s SKIP LOCKED
        ),
        moved AS (
          UPDATE triggers t SET next_run_at = a."nextRunAt"
          FROM asked a JOIN mine ON mine.id = a."triggerId"
          WHERE t.id = mine.id
          RETURNING a.run
        ),
        wanted AS (
          SELECT x.* FROM moved, jsonb_to_record(moved.run) AS x ${wantedRun}
          WHERE jsonb_typeof(moved.run) = 'object'
        ),
        ${addRuns("skip")}
        SELECT (SELECT count(*)::int FROM woken) AS woken`;
    },
  };
}
