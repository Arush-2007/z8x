import type { Database } from "./client";
import type { WorkflowScope } from "./drafts";
import { Prisma } from "./generated/client";
import { isInMonth } from "./month";
import { idOf } from "./runs-by-hand";

const { sql } = Prisma;

/** Somebody who asks again this soon gets the same file. */
const STILL_NEW = sql`interval '1 minute'`;
/** Nobody downloads a file any more that is as old as this. */
const REPLACED = sql`interval '10 minutes'`;

/** The months whose runs still have their content, such as `2026-12`. */
const months = (timeZone: Prisma.Sql) => sql`(
  SELECT to_char(now() AT TIME ZONE ${timeZone} - ago * interval '1 month',
    'YYYY-MM') AS month, ago
  FROM generate_series(0, 1) AS ago)`;

export interface MonthOfRuns {
  month: string;
  /** How many runs ended in it. */
  runs: number;
}

/**
 * This month and the one before, on the clocks of the workspace. Empty if the
 * workspace has no such workflow.
 */
export const readMonths = (
  database: Database,
  { workspaceId, workflowId }: WorkflowScope,
): Promise<MonthOfRuns[]> => database.$queryRaw`
  SELECT m.month, (
    SELECT count(*)::int FROM run_lines l
    WHERE l.workspace_id = w.workspace_id AND l.workflow_id = w.id
      AND ${isInMonth(sql`l.finished_at`, sql`m.month`, sql`s.time_zone`)}
  ) AS runs
  FROM workflows w JOIN workspaces s ON s.id = w.workspace_id
  CROSS JOIN LATERAL ${months(sql`s.time_zone`)} m
  WHERE w.id = ${idOf(workflowId)}::uuid
    AND w.workspace_id = ${workspaceId}::uuid
  ORDER BY m.ago`;

export interface WorkflowOfMonth {
  workflowId: string;
  name: string;
  runs: number;
}

/** The workflows whose runs ended in this month. Null if it is gone, or no month. */
export async function readWorkflowsOfMonth(
  database: Database,
  workspaceId: string,
  month: string,
): Promise<WorkflowOfMonth[] | null> {
  const [found] = await database.$queryRaw<{ workflows: WorkflowOfMonth[] }[]>`
    SELECT coalesce((
      SELECT jsonb_agg(jsonb_build_object(
          'workflowId', w.id, 'name', w.name, 'runs', ended.runs)
        ORDER BY lower(w.name), w.id)
      FROM (
        SELECT l.workflow_id, count(*) AS runs FROM run_lines l
        WHERE l.workspace_id = s.id
          AND ${isInMonth(sql`l.finished_at`, sql`m.month`, sql`s.time_zone`)}
        GROUP BY l.workflow_id
      ) ended JOIN workflows w ON w.id = ended.workflow_id
    ), '[]') AS workflows
    FROM workspaces s CROSS JOIN LATERAL ${months(sql`s.time_zone`)} m
    WHERE s.id = ${workspaceId}::uuid AND m.month = ${month}`;
  return found?.workflows ?? null;
}

/**
 * Asks the worker for the spreadsheet of a month. Returns its id, or null if the
 * workspace has no such workflow or the month is gone.
 */
export async function askSpreadsheet(
  database: Database,
  { workspaceId, workflowId }: WorkflowScope,
  month: string,
): Promise<string | null> {
  const [asked] = await database.$queryRaw<{ id: string }[]>`
    WITH wanted AS (
      SELECT w.id AS workflow_id, w.workspace_id, m.month
      FROM workflows w JOIN workspaces s ON s.id = w.workspace_id
      CROSS JOIN LATERAL ${months(sql`s.time_zone`)} m
      WHERE w.id = ${idOf(workflowId)}::uuid
        AND w.workspace_id = ${workspaceId}::uuid AND m.month = ${month}
    ),
    same AS (
      SELECT f.id FROM spreadsheets f JOIN wanted USING (workflow_id, month)
      WHERE f.problem IS NULL
        AND coalesce(f.made_at > now() - ${STILL_NEW}, true)
      ORDER BY f.created_at DESC LIMIT 1
    ),
    replaced AS (
      DELETE FROM spreadsheets f USING wanted
      WHERE f.workflow_id = wanted.workflow_id AND f.month = wanted.month
        AND coalesce(f.made_at < now() - ${REPLACED}, f.problem IS NOT NULL)
    ),
    added AS (
      INSERT INTO spreadsheets (workspace_id, workflow_id, month)
      SELECT workspace_id, workflow_id, month FROM wanted
      WHERE NOT EXISTS (SELECT 1 FROM same)
      RETURNING id
    )
    SELECT id::text FROM same UNION ALL SELECT id::text FROM added`;
  return asked?.id ?? null;
}

export interface AskedSpreadsheet {
  workflowName: string;
  month: string;
  state: "waiting" | "made" | "failed";
  /** Why it failed, for the person. */
  problem: string | null;
}

/** Null if the workspace has no such spreadsheet, or not any more. */
export async function readSpreadsheet(
  database: Database,
  workspaceId: string,
  id: string,
): Promise<AskedSpreadsheet | null> {
  const [asked] = await database.$queryRaw<AskedSpreadsheet[]>`
    SELECT w.name AS "workflowName", f.month, f.problem,
      CASE WHEN f.made_at IS NOT NULL THEN 'made'
        WHEN f.problem IS NOT NULL THEN 'failed' ELSE 'waiting' END AS state
    FROM spreadsheets f JOIN workflows w ON w.id = f.workflow_id
    WHERE f.id = ${idOf(id)}::uuid AND f.workspace_id = ${workspaceId}::uuid`;
  return asked ?? null;
}

/** One piece of a finished file, counted from 0. Null after the last one. */
export async function readSpreadsheetPart(
  database: Database,
  workspaceId: string,
  id: string,
  place: number,
): Promise<Uint8Array<ArrayBuffer> | null> {
  const [part] = await database.$queryRaw<{ data: Uint8Array<ArrayBuffer> }[]>`
    SELECT p.data FROM spreadsheet_parts p
    JOIN spreadsheets f ON f.id = p.spreadsheet_id
      AND f.workspace_id = p.workspace_id
    WHERE f.id = ${idOf(id)}::uuid AND p.workspace_id = ${workspaceId}::uuid
      AND f.made_at IS NOT NULL AND p.place = ${place}`;
  return part?.data ?? null;
}
