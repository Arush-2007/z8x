import { ANSWER_LOST, type JsonObject } from "@z8x/core/contracts";
import type { Database } from "./client";
import type { WorkflowScope } from "./drafts";
import { Prisma } from "./generated/client";
import { idOf } from "./runs-by-hand";
import { isUnusedEvent } from "./stopped";

const { sql } = Prisma;

/** Older runs say little about what a step gives now. */
const LATEST_RUNS = 10;
const ROWS_PER_STEP = 5;
/** Counted from 0, so this keeps three items of each row. */
const LAST_ITEM = 2;
/** What a person's “It arrived” saves. The app's real answer is not known. */
const onlyAnswerLost = JSON.stringify([{ [ANSWER_LOST]: true }]);

/** What a step really gave in the latest runs. */
export interface StepSample {
  /** The newest first. */
  items: JsonObject[];
  /** An output was too large for its row. Only the worker can read its file. */
  isTooLarge: boolean;
}

/**
 * Reads a few items of each step, for the variable picker. A step that has not
 * run lately is missing from the answer. Null if the workspace has no such
 * workflow.
 */
export async function readSamples(
  database: Database,
  { workspaceId, workflowId }: WorkflowScope,
  stepIds: string[],
): Promise<Map<string, StepSample> | null> {
  // What a run starts with is the output of its trigger.
  const rows = await database.$queryRaw<
    { stepId: string | null; items: JsonObject[] | null; isTooLarge: boolean }[]
  >`
    WITH workflow AS (
      SELECT id, workspace_id FROM workflows
      WHERE id = ${idOf(workflowId)}::uuid
        AND workspace_id = ${workspaceId}::uuid
    ),
    -- One split makes many runs, which know nothing of the steps before it. So
    -- they are looked at besides the others.
    latest AS (
      (${latestRuns(sql`r.parent_run_id IS NULL`)})
      UNION ALL (${latestRuns(sql`r.parent_run_id IS NOT NULL`)})
    ),
    given AS (
      SELECT start_node AS step_id, created_at, -1 AS item_index,
        trigger_data AS items, false AS is_too_large
      FROM latest WHERE start_node = ANY(${stepIds})
      UNION ALL
      SELECT s.node_id, l.created_at, s.item_index, s.output -> 'items',
        s.output ->> 'kind' = 'file'
      FROM latest l JOIN run_steps s
        ON s.run_id = l.id AND s.workspace_id = l.workspace_id
      WHERE s.node_id = ANY(${stepIds}) AND s.node_id <> l.start_node
        AND s.status = 'succeeded' AND s.output IS NOT NULL
        AND s.output -> 'items' IS DISTINCT FROM ${onlyAnswerLost}::jsonb
    ),
    numbered AS (
      SELECT *, row_number() OVER (
        PARTITION BY step_id ORDER BY created_at DESC, item_index) AS place
      FROM given
    )
    SELECT n.step_id AS "stepId", ${firstItems} AS items,
      coalesce(n.is_too_large, false) AS "isTooLarge"
    FROM workflow LEFT JOIN numbered n ON n.place <= ${ROWS_PER_STEP}
    ORDER BY n.step_id, n.place`;
  if (rows.length === 0) return null;

  const samples = new Map<string, StepSample>();
  for (const { stepId, items, isTooLarge } of rows) {
    if (stepId === null) continue;
    const sample = samples.get(stepId) ?? { items: [], isTooLarge: false };
    sample.items.push(...(items ?? []));
    sample.isTooLarge ||= isTooLarge;
    samples.set(stepId, sample);
  }
  return samples;
}

const latestRuns = (areChosen: Prisma.Sql) => sql`
  SELECT r.id, r.workspace_id, r.start_node, r.trigger_data, r.created_at
  FROM runs r JOIN workflow w
    ON w.id = r.workflow_id AND w.workspace_id = r.workspace_id
  WHERE NOT ${isUnusedEvent} AND ${areChosen}
  ORDER BY r.created_at DESC LIMIT ${LATEST_RUNS}`;

const firstItems = sql`jsonb_path_query_array(
  n.items, ${`$[0 to ${LAST_ITEM}]`}::jsonpath)`;
