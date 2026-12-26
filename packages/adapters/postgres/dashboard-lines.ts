import type { WorkflowScope } from "./drafts";
import { Prisma } from "./generated/client";
import { idOf } from "./runs-by-hand";

const { sql } = Prisma;

/** The runs that began on these days, both included, in the workspace's zone. */
export interface DashboardDays extends WorkflowScope {
  /** Such as `2026-12-24`. */
  from: string;
  to: string;
  timeZone: string;
}

export const isInDays = ({
  workspaceId,
  workflowId,
  from,
  to,
  timeZone,
}: DashboardDays) => sql`(
  l.workflow_id = ${idOf(workflowId)}::uuid
  AND l.workspace_id = ${workspaceId}::uuid
  AND l.created_at >= ${from}::date::timestamp AT TIME ZONE ${timeZone}
  AND l.created_at < (${to}::date + 1)::timestamp AT TIME ZONE ${timeZone})`;

/** The lines of what the steps did in those runs, or of what one step did. */
export const linesIn = (days: DashboardDays, stepId?: string) => sql`
  FROM run_lines l
  JOIN action_lines a ON a.run_id = l.run_id AND a.workflow_id = l.workflow_id
  WHERE ${isInDays(days)}
    ${stepId === undefined ? Prisma.empty : sql`AND a.node_id = ${stepId}`}`;

export const tookMs = sql`(extract(epoch FROM a.finished_at - a.started_at) * 1000)`;
/** Also one that the workflow went on after. */
export const isWrong = sql`(a.status = 'failed' OR a.error IS NOT NULL)`;

export const worked = sql`(l.status = 'succeeded')`;
export const wentWrong = sql`(l.status IN ('failed', 'done_with_errors'))`;

/** Which kept value of a step to count by, by the id of the step. */
export type KeptByStep = Record<string, string>;

/** What a step did on one branch, and with one kept value. */
export interface CountedLines {
  stepId: string;
  branch: string | null;
  kept: string | null;
  /** The lines that went well. */
  done: number;
  items: number;
  arrived: number;
  /** The newest version that has such lines. */
  version: number;
}

export const countedLines = (countBy: KeptByStep) => sql`
  a.node_id AS "stepId", a.way AS branch,
  a.kept ->> (${JSON.stringify(countBy)}::jsonb ->> a.node_id) AS kept,
  count(*) FILTER (WHERE a.status = 'succeeded')::int AS done,
  coalesce(sum(a.items), 0)::int AS items,
  coalesce(sum(a.arrived), 0)::int AS arrived, max(a.version) AS version`;
