import {
  type InFlight,
  type JsonObject,
  type PublishedWorkflow,
  publishedWorkflow,
  type SavedOutput,
  type SavedStep,
  WHOLE_STEP,
} from "@z8x/core/contracts";
import {
  arrivingItems,
  type PlannedStep,
  planRun,
  type RunOutput,
} from "@z8x/core/engine";
import type { Database } from "./client";
import { Prisma } from "./generated/client";
import { leftInFlight } from "./run-history";
import { idOf } from "./runs-by-hand";

const { sql } = Prisma;

type StepRow = Pick<
  SavedStep,
  "stepId" | "itemIndex" | "status" | "origins" | "branches" | "error"
>;

/** Where every item of a run came from and went, without the items themselves. */
export interface RunTrail {
  document: PublishedWorkflow;
  startStepId: string;
  plan: PlannedStep[];
  /** By step, in the order of the items. The whole step comes first. */
  rows: Map<string, StepRow[]>;
  /** What each finished step gave, with its places but without `items`. */
  outputs: Map<string, RunOutput>;
}

export interface RunScope {
  workspaceId: string;
  runId: string;
}

/** Null if the workspace has no such run. */
export async function readRunTrail(
  database: Database,
  { workspaceId, runId }: RunScope,
): Promise<RunTrail | null> {
  const [found] = await database.$queryRaw<
    {
      document: unknown;
      startStepId: string;
      started: number;
      rows: StepRow[];
      finishedAt: Date | null;
      inFlight: InFlight | null;
    }[]
  >`
    SELECT v.document, r.start_node AS "startStepId",
      r.finished_at AS "finishedAt", r.in_flight AS "inFlight",
      jsonb_array_length(r.trigger_data) AS started,
      coalesce((
        SELECT jsonb_agg(jsonb_build_object(
          'stepId', f.node_id, 'itemIndex', f.item_index, 'status', f.status,
          'origins', f.item_origins, 'branches', f.item_branches,
          'error', f.error) ORDER BY f.item_index)
        FROM run_steps f
        WHERE f.run_id = r.id AND f.workspace_id = r.workspace_id
      ), '[]') AS rows
    FROM runs r JOIN workflow_versions v ON v.id = r.workflow_version_id
    WHERE r.id = ${idOf(runId)}::uuid AND r.workspace_id = ${workspaceId}::uuid`;
  if (!found) return null;

  const document = publishedWorkflow.parse(found.document);
  const { startStepId } = found;
  const rows = new Map<string, StepRow[]>();
  for (const row of found.rows) {
    rows.set(row.stepId, [...(rows.get(row.stepId) ?? []), row]);
  }
  const left = leftInFlight(found);
  if (left) {
    const others = (rows.get(left.stepId) ?? []).filter(
      ({ itemIndex }) => !left.itemIndexes.includes(itemIndex),
    );
    const inDoubt = left.itemIndexes.map(
      (itemIndex): StepRow => ({
        stepId: left.stepId,
        itemIndex,
        status: "waiting",
        origins: null,
        branches: null,
        error: left.error,
      }),
    );
    rows.set(
      left.stepId,
      [...others, ...inDoubt].sort((a, b) => a.itemIndex - b.itemIndex),
    );
  }
  const outputs = new Map<string, RunOutput>([
    [
      startStepId,
      {
        items: [],
        origins: Array.from({ length: found.started }, () => []),
        branches: null,
      },
    ],
  ]);
  for (const [stepId, [first]] of rows) {
    if (first?.itemIndex !== WHOLE_STEP || first.status !== "succeeded") {
      continue;
    }
    const { origins, branches } = first;
    outputs.set(stepId, { items: [], origins: origins ?? [], branches });
  }
  return {
    document,
    startStepId,
    plan: planRun(document, startStepId),
    rows,
    outputs,
  };
}

/** The items that arrived at a step, by the step and the place they came from. */
export function arrivedAt({ plan, outputs }: RunTrail, stepId: string) {
  const planned = plan.find(({ step }) => step.id === stepId);
  return planned ? arrivingItems(planned, outputs) : [];
}

export interface RowPlace {
  stepId: string;
  itemIndex: number;
}

export interface RowData extends RowPlace {
  output: SavedOutput | null;
  failedSettings: JsonObject | null;
}

/** The data of some rows of a run, in one trip. */
export async function readRowData(
  database: Database,
  { workspaceId, runId }: RunScope,
  places: RowPlace[],
): Promise<RowData[]> {
  if (places.length === 0) return [];
  return database.$queryRaw<RowData[]>`
    SELECT f.node_id AS "stepId", f.item_index AS "itemIndex", f.output,
      f.failed_settings AS "failedSettings"
    FROM jsonb_to_recordset(${JSON.stringify(places)}::jsonb)
      AS x("stepId" text, "itemIndex" int)
    JOIN run_steps f ON f.run_id = ${idOf(runId)}::uuid
      AND f.node_id = x."stepId" AND f.item_index = x."itemIndex"
    WHERE f.workspace_id = ${workspaceId}::uuid
    ORDER BY f.item_index`;
}

/**
 * The items a run started with. Null when they take more than `mostBytes`, which
 * is too much for a page.
 */
export async function readTriggerData(
  database: Database,
  { workspaceId, runId }: RunScope,
  mostBytes: number,
): Promise<JsonObject[] | null> {
  const [found] = await database.$queryRaw<
    { items: JsonObject[] | null }[]
  >(sql`
    SELECT CASE WHEN octet_length(r.trigger_data::text) <= ${mostBytes}
      THEN r.trigger_data END AS items
    FROM runs r
    WHERE r.id = ${idOf(runId)}::uuid AND r.workspace_id = ${workspaceId}::uuid`);
  return found?.items ?? null;
}
