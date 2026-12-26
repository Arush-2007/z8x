import {
  type ActionLine,
  ANSWER_LOST,
  type DueRun,
  type HistoryRun,
  type HistoryStep,
  type HistoryStore,
  type JsonObject,
  publishedWorkflow,
  WHOLE_STEP,
} from "@z8x/core/contracts";
import { limits } from "@z8x/core/limits";
import type { Database } from "../client";
import { Prisma } from "../generated/client";
import { toPostgresJson } from "../runs/json";
import { isUnusedEvent } from "../stopped";
import { isDue } from "./due";

const { sql } = Prisma;

const REMOVED_AT_ONCE = 1_000;

/** The lines that the dashboards show. Only the worker writes them. */
export function postgresHistoryStore(database: Database): HistoryStore {
  return {
    async numberRuns(atMost) {
      const [, [answer]] = await database.$transaction([
        database.$queryRaw(takeTurnToNumber),
        database.$queryRaw<{ looked: number }[]>(numberQuery(atMost)),
        database.$executeRaw(passWaiting),
      ]);
      return answer?.looked ?? 0;
    },

    dueRuns: ({ atMost, except }) => database.$queryRaw<DueRun[]>`
      SELECT r.workspace_id::text AS "workspaceId", r.id::text AS "runId",
        r.workflow_version_id::text AS "workflowVersionId"
      FROM runs r
      WHERE ${isDue} AND r.status NOT IN ('queued', 'running')
        AND EXISTS (SELECT 1 FROM run_lines l WHERE l.run_id = r.id)
        AND r.id <> ALL(${except}::uuid[])
      ORDER BY r.created_at, r.split_item, r.id LIMIT ${atMost}`,

    async readRun(due, options) {
      const [run] = await database.$queryRaw<RunRow[]>(readQuery(due, options));
      if (!run) return null;
      const { document, movedAt, steps, split, ...values } = run;
      return {
        ...values,
        movedAt,
        workflow: document === null ? null : publishedWorkflow.parse(document),
        steps: steps.map(withDates),
        split: split && {
          ...split,
          earlierSteps: split.earlierSteps.map(withDates),
        },
      };
    },

    async readItems(workspaceId, wanted) {
      const rows = await database.$queryRaw<
        { index: number; items: JsonObject[] | null }[]
      >`
        SELECT w.index, (
          SELECT jsonb_agg(${wantedFields} ORDER BY item.index)
          FROM jsonb_array_elements(CASE w.source
              WHEN 'start' THEN r.trigger_data
              WHEN 'settings' THEN jsonb_build_array(s.failed_settings)
              ELSE s.output -> 'items' END)
            WITH ORDINALITY AS item(value, index)
          WHERE jsonb_typeof(item.value) = 'object') AS items
        FROM jsonb_to_recordset(${JSON.stringify(
          wanted.map(({ from, ...one }, index) => ({
            ...one,
            index,
            source: from,
          })),
        )}::jsonb) AS w(index int, "runId" uuid, "stepId" text,
          "itemIndex" int, source text, fields jsonb)
        JOIN runs r ON r.id = w."runId"
          AND r.workspace_id = ${workspaceId}::uuid
        LEFT JOIN run_steps s ON s.run_id = r.id
          AND s.workspace_id = r.workspace_id AND s.node_id = w."stepId"
          AND s.item_index = w."itemIndex"`;
      const found = new Map(rows.map(({ index, items }) => [index, items]));
      return wanted.map((_, index) => found.get(index) ?? []);
    },

    async writeRun(run, seen, written) {
      const [answer] = await database.$queryRaw<{ isWritten: boolean }[]>(
        writeQuery(run, seen, written),
      );
      return answer?.isWritten ?? false;
    },

    async removeOld() {
      let removed = REMOVED_AT_ONCE;
      while (removed === REMOVED_AT_ONCE) {
        removed = await database.$executeRaw`
          DELETE FROM run_lines WHERE run_id IN (
            SELECT run_id FROM run_lines WHERE finished_at
              < now() - ${limits.daysHistoryIsKept}::int * interval '1 day'
            LIMIT ${REMOVED_AT_ONCE} FOR UPDATE SKIP LOCKED)`;
      }
    },
  };
}

/** The lock's number: any that no other lock of ours uses. */
const NUMBER_LOCK = 7_318_002;

/**
 * One worker gives numbers at a time, or two would give the same ones. It may not
 * keep the others waiting for long either, as with `takeTurnToClaim`.
 *
 * Postgres expects thousands of runs to be due, and would read whole tables for
 * them. There are few almost always, so it looks up each one instead.
 */
const takeTurnToNumber = sql`
  SELECT set_config('idle_in_transaction_session_timeout', '2s', true),
    set_config('enable_hashjoin', 'off', true),
    set_config('enable_mergejoin', 'off', true),
    pg_advisory_xact_lock(${NUMBER_LOCK}::bigint)::text`;

/** The oldest runs that are due. The limit makes Postgres use the index. */
const oldestDue = sql`oldest AS MATERIALIZED (
  SELECT r.id FROM runs r WHERE ${isDue}
  ORDER BY r.created_at, r.split_item, r.id LIMIT 10000)`;

/** Test runs, and events that were kept and never started. */
const getsNoLine = sql`(v.is_private OR ${isUnusedEvent})`;

/**
 * All runs of one look at a sheet have the same `created_at`. The parts of a split
 * come in the order of its items. A run without a line is marked once it has
 * ended, so that it is not looked at again.
 */
const numberQuery = (atMost: number) => sql`
  WITH ${oldestDue},
  due AS MATERIALIZED (
    SELECT r.id, r.workspace_id, r.workflow_id, r.status, r.start_node,
      r.parent_run_id, r.split_item, r.active_ms, r.created_at, r.started_at,
      r.finished_at, v.number AS version, ${getsNoLine} AS gets_no_line
    FROM oldest JOIN runs r USING (id)
    JOIN workflow_versions v ON v.id = r.workflow_version_id
    WHERE NOT EXISTS (SELECT 1 FROM run_lines l WHERE l.run_id = r.id)
      AND NOT (${getsNoLine} AND r.status IN ('queued', 'running'))
    ORDER BY r.created_at, r.split_item, r.id LIMIT ${atMost}
  ),
  counted AS (
    INSERT INTO run_counts (workflow_id, workspace_id, runs)
    SELECT workflow_id, workspace_id, count(*) FROM due WHERE NOT gets_no_line
    GROUP BY workflow_id, workspace_id ORDER BY workflow_id
    ON CONFLICT (workflow_id) DO UPDATE SET
      runs = run_counts.runs + excluded.runs
    RETURNING workflow_id, runs
  ),
  added AS (
    INSERT INTO run_lines (run_id, workspace_id, workflow_id, number, version,
      status, start_node, parent_run_id, split_item, active_ms, created_at,
      started_at, finished_at)
    SELECT due.id, due.workspace_id, due.workflow_id,
      counted.runs + 1 - row_number() OVER (
        PARTITION BY due.workflow_id
        ORDER BY due.created_at DESC, due.split_item DESC, due.id DESC),
      due.version, due.status, due.start_node, due.parent_run_id,
      due.split_item, due.active_ms, due.created_at, due.started_at,
      due.finished_at
    FROM due JOIN counted ON counted.workflow_id = due.workflow_id
    WHERE NOT due.gets_no_line
  ),
  passed AS (
    UPDATE runs r SET history_status = r.status FROM (
      SELECT id FROM runs
      WHERE id IN (SELECT id FROM due WHERE gets_no_line)
      ORDER BY id FOR UPDATE SKIP LOCKED
    ) locked WHERE r.id = locked.id
  )
  SELECT count(*)::int AS looked FROM due`;

/**
 * A run in a long queue has nothing to write, so it is marked as well. Not the
 * ones that just came: a worker could not take them at that very moment, and
 * would come back for them only a second later.
 */
const passWaiting = sql`
  WITH ${oldestDue}
  UPDATE runs r SET history_status = r.status FROM (
    SELECT r.id FROM runs r
    WHERE r.id IN (SELECT id FROM oldest) AND r.status = 'queued'
      AND r.wake_at < now() - interval '10 seconds'
      AND EXISTS (SELECT 1 FROM run_lines l WHERE l.run_id = r.id)
    ORDER BY r.id FOR UPDATE SKIP LOCKED
  ) waiting WHERE r.id = waiting.id`;

/** A date inside JSON arrives as text. */
type StepRow = Omit<HistoryStep, "startedAt" | "finishedAt"> & {
  startedAt: string | null;
  finishedAt: string | null;
};
type RunRow = Omit<HistoryRun, "workflow" | "steps" | "split"> & {
  document: unknown;
  steps: StepRow[];
  split:
    | (Omit<NonNullable<HistoryRun["split"]>, "earlierSteps"> & {
        earlierSteps: StepRow[];
      })
    | null;
};

const asDate = (text: string | null) => (text === null ? null : new Date(text));
const withDates = (step: StepRow): HistoryStep => ({
  ...step,
  startedAt: asDate(step.startedAt),
  finishedAt: asDate(step.finishedAt),
});

const stepAsJson = sql`jsonb_build_object(
  'runId', s.run_id, 'stepId', s.node_id, 'itemIndex', s.item_index,
  'status', s.status, 'origins', s.item_origins, 'branches', s.item_branches,
  'error', s.error, 'startedAt', s.started_at, 'finishedAt', s.finished_at,
  'waitedFor', s.waited_for, 'file', s.output ->> 'key',
  'isAnswerLost', s.item_index <> ${WHOLE_STEP}::int
    AND coalesce(s.output #> '{items,0}' ? ${ANSWER_LOST}, false),
  'hasFilledSettings', s.failed_settings IS NOT NULL)`;

/** The run with all its rows, and those of the runs before a split. */
const readQuery = (
  { workspaceId, runId, workflowVersionId }: DueRun,
  { withWorkflow }: { withWorkflow: boolean },
) => sql`
  WITH RECURSIVE before AS (
    SELECT p.id, p.parent_run_id, p.start_node, p.trigger_data
    FROM runs r JOIN runs p
      ON p.id = r.parent_run_id AND p.workspace_id = r.workspace_id
    WHERE r.id = ${runId}::uuid AND r.workspace_id = ${workspaceId}::uuid
    UNION ALL
    SELECT p.id, p.parent_run_id, p.start_node, p.trigger_data
    FROM before JOIN runs p ON p.id = before.parent_run_id
      AND p.workspace_id = ${workspaceId}::uuid
  )
  SELECT r.xmin::text AS seen, r.finished_at IS NOT NULL AS "hasEnded",
    r.finished_at AS "finishedAt", r.created_at AS "createdAt",
    v.number AS version, l.version AS "lineVersion",
    r.first_version AS "firstVersion", r.moved_at AS "movedAt",
    CASE WHEN ${withWorkflow} THEN v.document END AS document,
    r.start_node AS "startStepId", l.name IS NOT NULL AS "isNamed",
    jsonb_array_length(r.trigger_data) AS started,
    coalesce((
      SELECT jsonb_agg(${stepAsJson}) FROM run_steps s
      WHERE s.run_id = r.id AND s.workspace_id = r.workspace_id
    ), '[]') AS steps,
    CASE WHEN r.parent_run_id IS NOT NULL THEN jsonb_build_object(
      'itemIndex', r.split_item,
      'trigger', (
        SELECT jsonb_build_object('runId', b.id, 'stepId', b.start_node,
          'started', jsonb_array_length(b.trigger_data))
        FROM before b WHERE b.parent_run_id IS NULL),
      'earlierSteps', coalesce((
        SELECT jsonb_agg(${stepAsJson}) FROM run_steps s
        WHERE s.run_id IN (SELECT id FROM before)
          AND s.workspace_id = r.workspace_id
      ), '[]')) END AS split,
    coalesce((
      SELECT jsonb_agg(jsonb_build_object('stepId', a.node_id, 'place', a.place))
      FROM action_lines a
      WHERE a.run_id = r.id AND a.workspace_id = r.workspace_id
    ), '[]') AS written
  FROM runs r JOIN workflow_versions v ON v.id = r.workflow_version_id
  JOIN run_lines l ON l.run_id = r.id
  WHERE r.id = ${runId}::uuid AND r.workspace_id = ${workspaceId}::uuid
    AND r.workflow_version_id = ${workflowVersionId}::uuid`;

/**
 * An item can hold a whole web page, so only the fields at its top that a wanted
 * path begins with are read. Which of them is meant is up to `fieldOf`, because
 * names may contain dots. A path of nothing is the whole item.
 */
const wantedFields = sql`(
  SELECT coalesce(jsonb_object_agg(field.key, field.value), '{}')
  FROM jsonb_each(item.value) field
  WHERE field.key = ${ANSWER_LOST} OR EXISTS (
    SELECT 1 FROM jsonb_array_elements_text(w.fields) AS path
    WHERE path = '' OR path = field.key OR starts_with(path, field.key || '.')))`;

/**
 * The first part takes the run only as it was seen. Everything else depends on
 * that part, so either all of it is written or nothing. A worker that takes the
 * run at the same moment goes first.
 */
function writeQuery(
  { workspaceId, runId }: DueRun,
  seen: string,
  { lines, name }: { lines: ActionLine[]; name: string | null },
): Prisma.Sql {
  const rows = lines.map((line) => ({
    node_id: line.stepId,
    place: line.place,
    version: line.version,
    status: line.status,
    way: line.way,
    items: line.items,
    arrived: line.arrived,
    kept: line.kept,
    error: line.error,
    started_at: line.startedAt,
    finished_at: line.finishedAt,
    waited_for: line.waitedFor,
  }));
  return sql`
    WITH seen AS (
      SELECT r.id FROM runs r
      WHERE r.id = ${runId}::uuid AND r.workspace_id = ${workspaceId}::uuid
        AND r.xmin::text = ${seen}
      FOR NO KEY UPDATE SKIP LOCKED
    ),
    marked AS (
      UPDATE runs r SET history_status = r.status FROM seen
      WHERE r.id = seen.id
      RETURNING r.id, r.workflow_version_id, r.status, r.active_ms,
        r.started_at, r.finished_at
    ),
    line AS (
      UPDATE run_lines l SET status = marked.status, version = v.number,
        active_ms = marked.active_ms, started_at = marked.started_at,
        finished_at = marked.finished_at,
        name = coalesce(l.name, ${toPostgresJson([name])}::jsonb ->> 0)
      FROM marked JOIN workflow_versions v
        ON v.id = marked.workflow_version_id
      WHERE l.run_id = marked.id
      RETURNING l.run_id, l.workspace_id, l.workflow_id
    ),
    added AS (
      INSERT INTO action_lines (run_id, workspace_id, workflow_id, node_id,
        place, version, status, way, items, arrived, kept, error, started_at,
        finished_at, waited_for)
      SELECT line.run_id, line.workspace_id, line.workflow_id, a.node_id,
        a.place, a.version, a.status::step_status, a.way, a.items, a.arrived,
        a.kept, a.error, a.started_at, a.finished_at, a.waited_for
      FROM line, jsonb_to_recordset(${toPostgresJson(rows)}::jsonb) AS a(
        node_id text, place int, version int, status text, way text, items int,
        arrived int, kept jsonb, error text, started_at timestamptz,
        finished_at timestamptz, waited_for text)
      ON CONFLICT (run_id, node_id, place) DO NOTHING
    )
    SELECT EXISTS (SELECT 1 FROM marked) AS "isWritten"`;
}
