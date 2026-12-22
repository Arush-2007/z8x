import type { SavedError } from "@z8x/core/contracts";
import { limits, planOf } from "@z8x/core/limits";
import type { Database } from "./client";

/** Something the owner should know. The `id` changes when it happens again. */
export type Notice = { id: string; at: Date | null } & (
  | {
      kind: "run-failed" | "run-paused";
      runId: string;
      workflowName: string;
      error: string | null;
    }
  | { kind: "workflow-paused"; workflowId: string; workflowName: string }
  /** A watched resource that cannot be read, once for each workflow. */
  | {
      kind: "check-failed";
      workflowId: string;
      workflowName: string;
      error: string | null;
    }
  | { kind: "limit-reached"; runsPerMonth: number }
);

const DAYS = 7;
const RUNS_SHOWN = 10;
const OTHERS_SHOWN = 10;

/** What needs attention now comes first, and then the latest runs. */
export async function listNotices(
  database: Database,
  { workspaceId }: { workspaceId: string },
): Promise<Notice[]> {
  const [months, workflows, checks, runs] = await Promise.all([
    database.$queryRaw<{ month: string; plan: string; runs: number }[]>`
      SELECT u.month::text, s.plan, u.runs
      FROM usage u JOIN workspaces s ON s.id = u.workspace_id
      WHERE u.workspace_id = ${workspaceId}::uuid
        AND u.month = date_trunc('month', now() AT TIME ZONE 'UTC')::date`,
    database.workflow.findMany({
      where: {
        workspaceId,
        pausedAt: { not: null },
        pauseReason: "failures",
      },
      select: { id: true, name: true, pausedAt: true },
      orderBy: { pausedAt: "desc" },
      take: OTHERS_SHOWN,
    }),
    database.$queryRaw<
      {
        id: string;
        workflowId: string;
        workflowName: string;
        error: SavedError;
      }[]
    >`
      SELECT DISTINCT c.id::text, w.id::text AS "workflowId",
        w.name AS "workflowName", c.error
      FROM checks c
      JOIN triggers t ON t.check_id = c.id AND t.workspace_id = c.workspace_id
      JOIN workflows w ON w.id = t.workflow_id
      WHERE c.workspace_id = ${workspaceId}::uuid AND c.error IS NOT NULL
      ORDER BY "workflowName", c.id::text LIMIT ${OTHERS_SHOWN}`,
    database.$queryRaw<
      {
        id: string;
        isPaused: boolean;
        workflowName: string;
        at: Date;
        error: string | null;
      }[]
    >`
      SELECT r.id::text, r.status = 'paused' AS "isPaused",
        w.name AS "workflowName",
        coalesce(r.finished_at, r.started_at, r.created_at) AS at,
        (SELECT f.error ->> 'message' FROM run_steps f
          WHERE f.run_id = r.id AND f.workspace_id = r.workspace_id
            AND f.error IS NOT NULL
            AND f.status IN ('failed', 'waiting')
          ORDER BY f.finished_at DESC NULLS FIRST, f.item_index LIMIT 1
        ) AS error
      FROM (
        SELECT * FROM runs
        WHERE workspace_id = ${workspaceId}::uuid
          AND status IN ('failed', 'paused')
          AND created_at >= now() - ${DAYS}::int * interval '1 day'
        ORDER BY created_at DESC LIMIT ${RUNS_SHOWN}
      ) r JOIN workflows w ON w.id = r.workflow_id
      ORDER BY r.created_at DESC`,
  ]);

  return [
    ...months.flatMap(({ month, plan, runs }): Notice[] => {
      const runsPerMonth = limits.runsPerMonth[planOf(plan)];
      return runs >= runsPerMonth
        ? [
            {
              id: `limit ${month} ${runsPerMonth}`,
              kind: "limit-reached",
              at: null,
              runsPerMonth,
            },
          ]
        : [];
    }),
    ...workflows.map(
      ({ id, name, pausedAt }): Notice => ({
        id: `workflow ${id} ${pausedAt?.getTime()}`,
        kind: "workflow-paused",
        at: pausedAt,
        workflowId: id,
        workflowName: name,
      }),
    ),
    ...checks.map(
      ({ id, error, ...workflow }): Notice => ({
        id: `check ${id} ${workflow.workflowId}`,
        kind: "check-failed",
        at: null,
        ...workflow,
        error: error.message,
      }),
    ),
    ...runs.map(
      ({ id, isPaused, ...run }): Notice => ({
        id: `run ${id} ${isPaused ? "paused" : "failed"}`,
        kind: isPaused ? "run-paused" : "run-failed",
        runId: id,
        ...run,
      }),
    ),
  ];
}
