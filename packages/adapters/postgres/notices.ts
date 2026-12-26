import type { SavedError } from "@z8x/core/contracts";
import { limits, planOf } from "@z8x/core/limits";
import { isOpenApproval } from "./approvals";
import type { Database } from "./client";
import { Prisma } from "./generated/client";
import { type KeptEvents, listKeptEvents } from "./kept-events";
import { withNames } from "./step-names";

const { sql } = Prisma;

/** Something the owner should know. The `id` changes when it happens again. */
export type Notice = { id: string; at: Date | null } & (
  | {
      kind: "run-failed" | "run-paused";
      runId: string;
      workflowName: string;
      error: string | null;
    }
  /** A step asks whether something is right. `title` is its question. */
  | {
      kind: "approval";
      approvalId: string;
      workflowName: string;
      title: string;
    }
  | { kind: "workflow-paused"; workflowId: string; workflowName: string }
  /**
   * A watched resource that cannot be read, or that was read and has a problem.
   * Once for each workflow.
   */
  | {
      kind: "check-failed" | "check-problem";
      workflowId: string;
      workflowName: string;
      error: string | null;
    }
  | { kind: "limit-reached"; runsPerMonth: number }
  /** Events wait for somebody to start or discard them. */
  | ({ kind: "events-kept" } & Pick<
      KeptEvents,
      "workflowId" | "workflowName" | "count" | "isFull"
    >)
);

const DAYS = 7;
const RUNS_SHOWN = 10;
/** These wait until somebody looks at them, so nothing newer may hide them. */
const PAUSED_RUNS_SHOWN = 50;
const OTHERS_SHOWN = 10;

/** What waits for a person comes first, and the ones that failed last. */
export async function listNotices(
  database: Database,
  { workspaceId }: { workspaceId: string },
): Promise<Notice[]> {
  const [asked, paused, months, kept, workflows, checks, failed] =
    await Promise.all([
      listOpenApprovals(database, workspaceId),
      listRunNotices(
        database,
        "run-paused",
        sql`r.workspace_id = ${workspaceId}::uuid AND r.status = 'paused'`,
        PAUSED_RUNS_SHOWN,
      ),
      database.$queryRaw<{ month: string; plan: string; runs: number }[]>`
      SELECT u.month::text, s.plan, u.runs
      FROM usage u JOIN workspaces s ON s.id = u.workspace_id
      WHERE u.workspace_id = ${workspaceId}::uuid
        AND u.month = date_trunc('month', now() AT TIME ZONE 'UTC')::date`,
      listKeptEvents(database, { workspaceId }),
      database.workflow.findMany({
        where: {
          workspaceId,
          pausedAt: { not: null },
          pauseReason: "failures",
          closedAt: null,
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
          hasFailed: boolean;
        }[]
      >`
      SELECT DISTINCT c.id::text, w.id::text AS "workflowId",
        w.name AS "workflowName", c.error, c.failures > 0 AS "hasFailed"
      FROM checks c
      JOIN triggers t ON t.check_id = c.id AND t.workspace_id = c.workspace_id
      JOIN workflows w ON w.id = t.workflow_id
      WHERE c.workspace_id = ${workspaceId}::uuid AND c.error IS NOT NULL
      ORDER BY "workflowName", c.id::text LIMIT ${OTHERS_SHOWN}`,
      listRunNotices(
        database,
        "run-failed",
        sql`r.workspace_id = ${workspaceId}::uuid AND r.status = 'failed'
        AND r.created_at >= now() - ${DAYS}::int * interval '1 day'`,
        RUNS_SHOWN,
      ),
    ]);

  return [
    ...asked,
    ...paused,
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
    ...kept.slice(0, OTHERS_SHOWN).map(
      ({ workflowId, workflowName, count, isFull, latestAt }): Notice => ({
        // New ones are news, until the bell was opened again.
        id: `events ${workflowId} ${latestAt.getTime()}`,
        kind: "events-kept",
        at: latestAt,
        workflowId,
        workflowName,
        count,
        isFull,
      }),
    ),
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
      ({ id, error, hasFailed, ...workflow }): Notice => ({
        id: `${hasFailed ? "check" : "problem"} ${id} ${workflow.workflowId}`,
        kind: hasFailed ? "check-failed" : "check-problem",
        at: null,
        ...workflow,
        error: error.message,
      }),
    ),
    ...failed,
  ];
}

/** The questions that expire first come first. */
async function listOpenApprovals(
  database: Database,
  workspaceId: string,
): Promise<Notice[]> {
  const asked = await database.$queryRaw<
    { approvalId: string; at: Date; workflowName: string; title: string }[]
  >`
    SELECT a.id::text AS "approvalId", a.created_at AS at,
      w.name AS "workflowName", a.content ->> 'title' AS title
    FROM approvals a
    JOIN runs r ON r.id = a.run_id AND r.workspace_id = a.workspace_id
    JOIN workflows w ON w.id = r.workflow_id
    WHERE a.workspace_id = ${workspaceId}::uuid AND ${isOpenApproval}
    ORDER BY a.expires_at, a.id LIMIT ${PAUSED_RUNS_SHOWN}`;
  return asked.map((question) => ({
    id: `approval ${question.approvalId}`,
    kind: "approval",
    ...question,
  }));
}

/** The newest runs that `where` finds, each with its latest error. */
async function listRunNotices(
  database: Database,
  kind: "run-failed" | "run-paused",
  where: Prisma.Sql,
  atMost: number,
): Promise<Notice[]> {
  const runs = await database.$queryRaw<
    {
      id: string;
      workflowName: string;
      at: Date;
      error: string | null;
      steps: { id: string; name: string }[];
    }[]
  >`
    SELECT r.id::text, w.name AS "workflowName",
      coalesce(r.finished_at, r.started_at, r.created_at) AS at,
      (SELECT f.error ->> 'message' FROM run_steps f
        WHERE f.run_id = r.id AND f.workspace_id = r.workspace_id
          AND f.error IS NOT NULL AND f.status IN ('failed', 'waiting')
        ORDER BY f.finished_at DESC NULLS FIRST, f.item_index LIMIT 1
      ) AS error,
      coalesce((SELECT jsonb_agg(jsonb_build_object(
          'id', step -> 'id', 'name', step -> 'name'))
        FROM jsonb_array_elements(v.document -> 'steps') AS step
      ), '[]') AS steps
    FROM (
      SELECT * FROM runs r WHERE ${where}
      ORDER BY r.created_at DESC LIMIT ${atMost}
    ) r
    JOIN workflows w ON w.id = r.workflow_id
    JOIN workflow_versions v ON v.id = r.workflow_version_id
    ORDER BY r.created_at DESC`;
  return runs.map(({ id, error, steps, ...run }) => ({
    id: `run ${id} ${kind}`,
    kind,
    runId: id,
    ...run,
    error: error && withNames(error, { steps }),
  }));
}
