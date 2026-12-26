import {
  type ItemBranches,
  type JsonObject,
  type SavedOutput,
  WHOLE_STEP,
} from "@z8x/core/contracts";
import type { Database } from "./client";
import {
  type CountedLines,
  countedLines,
  type DashboardDays,
  isWrong,
  type KeptByStep,
  linesIn,
  tookMs,
  wentWrong,
  worked,
} from "./dashboard-lines";
import type { WorkflowScope } from "./drafts";
import { Prisma } from "./generated/client";
import { idOf } from "./runs-by-hand";

const { sql } = Prisma;

/** What the page of a step counts, besides what `countSteps` does. */
export interface StepMeasures {
  /** Each email has a line of its own, and each branch that a run took. */
  lines: number;
  failedLines: number;
  averageLineMs: number | null;
  longestLineMs: number | null;
  /** Of all that the step did in one run. */
  longestRunMs: number | null;
  /** Of the numbers that it kept as a range. */
  least: number | null;
  most: number | null;
  sum: number | null;
  /** How many numbers those are. */
  numbers: number;
  /** How many runs wait in it now, whenever they began. */
  waiting: number;
  /** How the runs that a split made in it have ended. */
  runsWorked: number;
  runsFailed: number;
}

export async function measureStep(
  database: Database,
  days: DashboardDays,
  { stepId, range = "" }: { stepId: string; range?: string },
): Promise<StepMeasures> {
  const { workspaceId, workflowId } = days;
  const [found] = await database.$queryRaw<StepMeasures[]>`
    WITH mine AS (
      SELECT a.run_id, a.started_at, a.finished_at, a.items,
        ${tookMs} AS ms, ${isWrong} AS "isWrong",
        nullif(a.kept -> ${range}, 'null') AS range
      ${linesIn(days, stepId)}
    ), ranges AS (
      SELECT min((range ->> 'least')::float8) AS least,
        max((range ->> 'most')::float8) AS most,
        sum((range ->> 'sum')::float8) AS sum,
        coalesce(sum(items), 0)::int AS numbers
      FROM mine WHERE jsonb_typeof(range) = 'object'
    ), made AS (
      SELECT count(*) FILTER (WHERE ${worked})::int AS worked,
        count(*) FILTER (WHERE ${wentWrong})::int AS failed
      FROM run_lines l
      WHERE l.parent_run_id IN (SELECT run_id FROM mine)
        AND l.start_node = ${stepId} AND l.workspace_id = ${workspaceId}::uuid
    )
    SELECT count(*)::int AS lines,
      count(*) FILTER (WHERE "isWrong")::int AS "failedLines",
      avg(ms)::float8 AS "averageLineMs", max(ms)::float8 AS "longestLineMs",
      (SELECT max(ms)::float8 FROM (
        SELECT extract(epoch FROM max(finished_at) - min(started_at)) * 1000
          AS ms FROM mine GROUP BY run_id
      ) one) AS "longestRunMs",
      (SELECT least FROM ranges) AS least, (SELECT most FROM ranges) AS most,
      (SELECT sum FROM ranges) AS sum, (SELECT numbers FROM ranges) AS numbers,
      (SELECT count(DISTINCT s.run_id)::int
        FROM runs r JOIN run_steps s ON s.run_id = r.id
        JOIN workflow_versions v ON v.id = r.workflow_version_id
        WHERE r.workflow_id = ${idOf(workflowId)}::uuid
          AND r.workspace_id = ${workspaceId}::uuid AND r.finished_at IS NULL
          AND NOT v.is_private AND s.node_id = ${stepId}
          AND s.status = 'waiting' AND s.waited_for IS NOT NULL) AS waiting,
      (SELECT worked FROM made) AS "runsWorked",
      (SELECT failed FROM made) AS "runsFailed"
    FROM mine`;
  // One row, also for a step that did nothing.
  return found as StepMeasures;
}

export interface StepLine {
  runId: string;
  /** The chosen value of the run, or its number, such as “#12”. */
  runName: string;
  place: number;
  version: number;
  status: "succeeded" | "failed";
  way: string | null;
  items: number;
  arrived: number | null;
  kept: JsonObject | null;
  error: string | null;
  startedAt: Date | null;
  finishedAt: Date;
  /** Of the runs that a split made here, how many have worked. */
  worked: number;
  /** The run was deleted, and only this line is left. */
  isGone: boolean;
}

/** Several lines that stand as one, such as those of one look at a sheet. */
export interface StepLineGroup {
  createdAt: Date;
  size: number;
  /** The first of them. */
  lines: StepLine[];
  /** What all of them did, for “3 rows changed”. */
  counted: CountedLines[];
}

export interface StepFilter {
  onlyFailed: boolean;
  way: string | null;
  /** In a kept value, or in the name of the run without one. */
  search: { text: string; kept: string | null } | null;
}

const fits = ({ way, search }: StepFilter) => sql`(
  ${way === null ? sql`true` : sql`a.way = ${way}`}
  AND ${search ? hasText(search) : sql`true`})`;

const NAME = sql`coalesce(l.name, '#' || l.number)`;

function hasText({ text, kept }: NonNullable<StepFilter["search"]>) {
  // Otherwise “#1” would find every run from 10 to 19 too.
  if (kept === null && /^#\d+$/.test(text)) return sql`${NAME} = ${text}`;
  const pattern = `%${text.replace(/[\\%_]/g, "\\$&")}%`;
  return kept === null
    ? sql`${NAME} ILIKE ${pattern}`
    : sql`a.kept ->> ${kept} ILIKE ${pattern}`;
}

/** The newest runs first. A page after the last gives the last. */
export async function listStepLines(
  database: Database,
  days: DashboardDays,
  {
    stepId,
    filter,
    page,
    pageSize,
    together,
  }: {
    stepId: string;
    filter: StepFilter;
    page: number;
    pageSize: number;
    /** Runs that began together stand as one, with at most so many of them. */
    together?: { atMost: number; countBy: KeptByStep };
  },
): Promise<{
  groups: StepLineGroup[];
  page: number;
  /** Of all pages, with `onlyFailed` and without. */
  all: number;
  failed: number;
  /** How many runs those are that are shown. */
  runs: number;
}> {
  const mine = sql`${linesIn(days, stepId)} AND ${fits(filter)}`;
  const shown = filter.onlyFailed ? isWrong : sql`true`;
  const one = together ? sql`DISTINCT l.created_at` : sql`*`;
  const [counted] = await database.$queryRaw<
    { all: number; failed: number; runs: number }[]
  >`
    SELECT count(${one})::int AS "all",
      count(${one}) FILTER (WHERE ${isWrong})::int AS failed,
      count(DISTINCT a.run_id) FILTER (WHERE ${shown})::int AS runs ${mine}`;
  const { all = 0, failed = 0, runs = 0 } = counted ?? {};
  const pages = Math.max(
    1,
    Math.ceil((filter.onlyFailed ? failed : all) / pageSize),
  );
  const at = Math.min(Math.max(1, page), pages);
  const slice = sql`LIMIT ${pageSize} OFFSET ${(at - 1) * pageSize}`;

  const groups = together
    ? await readTogether(
        database,
        days,
        stepId,
        (
          await database.$queryRaw<{ createdAt: Date }[]>`
            SELECT DISTINCT l.created_at AS "createdAt" ${mine} AND ${shown}
            ORDER BY 1 DESC ${slice}`
        ).map(({ createdAt }) => createdAt),
        together,
      )
    : (
        await database.$queryRaw<(StepLine & { createdAt: Date })[]>`
          SELECT l.created_at AS "createdAt", ${lineColumns} ${mine} AND ${shown}
          ORDER BY l.created_at DESC, l.number DESC, a.place ${slice}`
      ).map(({ createdAt, ...line }) => ({
        createdAt,
        size: 1,
        lines: [line],
        counted: [],
      }));
  return { groups, page: at, all, failed, runs };
}

const lineColumns = sql`a.run_id::text AS "runId", ${NAME} AS "runName",
  a.place, a.version, a.status::text AS status, a.way, a.items, a.arrived,
  a.kept, a.error, a.started_at AS "startedAt", a.finished_at AS "finishedAt",
  (SELECT count(*)::int FROM run_lines c WHERE c.parent_run_id = a.run_id
    AND c.start_node = a.node_id AND c.workspace_id = a.workspace_id
    AND c.status = 'succeeded') AS worked,
  NOT EXISTS (SELECT 1 FROM runs r WHERE r.id = a.run_id
    AND r.workspace_id = a.workspace_id) AS "isGone"`;

async function readTogether(
  database: Database,
  days: DashboardDays,
  stepId: string,
  times: Date[],
  { atMost, countBy }: { atMost: number; countBy: KeptByStep },
): Promise<StepLineGroup[]> {
  if (times.length === 0) return [];
  const theirs = sql`${linesIn(days, stepId)}
    AND l.created_at IN (${Prisma.join(times)})`;
  const [lines, counted] = await Promise.all([
    database.$queryRaw<(StepLine & { createdAt: Date; size: number })[]>`
      SELECT * FROM (
        SELECT l.created_at AS "createdAt",
          count(*) OVER (PARTITION BY l.created_at)::int AS size,
          row_number() OVER (PARTITION BY l.created_at
            ORDER BY l.number, a.place)::int AS nth, ${lineColumns} ${theirs}
      ) numbered WHERE nth <= ${atMost} ORDER BY nth`,
    database.$queryRaw<(CountedLines & { createdAt: Date })[]>`
      SELECT l.created_at AS "createdAt", ${countedLines(countBy)} ${theirs}
      GROUP BY 1, 2, 3, 4`,
  ]);
  return times.map((createdAt) => {
    const isSame = (one: { createdAt: Date }) =>
      one.createdAt.getTime() === createdAt.getTime();
    const own = lines.filter(isSame);
    return {
      createdAt,
      size: own[0]?.size ?? 0,
      lines: own,
      counted: counted.filter(isSame),
    };
  });
}

/** The settings of a step from one version to the next that changed them. */
export interface StepSetup {
  /** The number of the version. */
  number: number;
  from: Date;
  /** Null while they are in use. */
  until: Date | null;
}

/** The newest first. */
export async function listStepSetups(
  database: Database,
  { workspaceId, workflowId }: WorkflowScope,
  stepId: string,
  { atMost }: { atMost: number },
): Promise<StepSetup[]> {
  return database.$queryRaw<StepSetup[]>`
    WITH versions AS (
      SELECT v.number, v.created_at, jsonb_path_query_first(v.document,
        '$.steps[*] ? (@.id == $id)', jsonb_build_object('id', ${stepId}::text))
        AS step
      FROM workflow_versions v
      WHERE v.workflow_id = ${idOf(workflowId)}::uuid
        AND v.workspace_id = ${workspaceId}::uuid AND NOT v.is_private
    ), changes AS (
      SELECT number, created_at, step IS NOT NULL AS "isThere",
        md5(step ->> 'settings') IS DISTINCT FROM
          lag(md5(step ->> 'settings')) OVER (ORDER BY number) AS "isNew"
      FROM versions
    )
    SELECT number, "from", until FROM (
      SELECT number, created_at AS "from", "isThere",
        lead(created_at) OVER (ORDER BY number) AS until
      FROM changes WHERE "isNew"
    ) setups WHERE "isThere" ORDER BY number DESC LIMIT ${atMost}`;
}

/** What a step kept last, whenever that was. */
export async function readLastKept(
  database: Database,
  { workspaceId, workflowId }: WorkflowScope,
  { stepId, kept }: { stepId: string; kept: string },
): Promise<string | null> {
  const [found] = await database.$queryRaw<{ value: string | null }[]>`
    SELECT a.kept ->> ${kept} AS value FROM action_lines a
    WHERE a.workflow_id = ${idOf(workflowId)}::uuid
      AND a.workspace_id = ${workspaceId}::uuid AND a.node_id = ${stepId}
    ORDER BY a.finished_at DESC LIMIT 1`;
  return found?.value ?? null;
}

/** A line whose content a person wants to see. */
export interface OpenedLine {
  version: number;
  way: string | null;
  isGone: boolean;
  /** In which its run ended, such as `2026-12`. Null while it goes on. */
  month: string | null;
  /** Null if it is too large for a page, or if the step gave nothing. */
  output: SavedOutput | null;
  isTooLarge: boolean;
  /** Of all that is in `output`. Null if the step has no branches. */
  branches: ItemBranches | null;
}

/** Lines that the workspace does not have are left out. */
export async function readOpenedLines(
  database: Database,
  { workspaceId, workflowId }: WorkflowScope,
  stepId: string,
  {
    lines,
    mostBytes,
  }: { lines: { runId: string; place: number }[]; mostBytes: number },
): Promise<OpenedLine[]> {
  const asked = lines.filter(({ runId }) => idOf(runId) !== null);
  if (asked.length === 0) return [];
  return database.$queryRaw<OpenedLine[]>`
    SELECT a.version, a.way, r.id IS NULL AS "isGone",
      to_char(l.finished_at AT TIME ZONE s.time_zone, 'YYYY-MM') AS month,
      CASE WHEN size.bytes <= ${mostBytes} THEN found.output END AS output,
      coalesce(size.bytes > ${mostBytes}, false) AS "isTooLarge",
      found.branches
    FROM jsonb_to_recordset(${JSON.stringify(asked)}::jsonb)
      AS x("runId" uuid, place int)
    JOIN action_lines a ON a.run_id = x."runId" AND a.place = x.place
    JOIN run_lines l ON l.run_id = a.run_id
    JOIN workspaces s ON s.id = a.workspace_id
    LEFT JOIN runs r ON r.id = a.run_id AND r.workspace_id = a.workspace_id
    LEFT JOIN LATERAL (
      -- What a trigger gave stands in the run itself.
      SELECT jsonb_build_object('kind', 'full', 'items', r.trigger_data)
        AS output, NULL::jsonb AS branches
      WHERE r.start_node = a.node_id AND r.parent_run_id IS NULL
      UNION ALL
      -- An item that was sent on its own, or else the whole step.
      (SELECT f.output, f.item_branches FROM run_steps f
        WHERE f.run_id = r.id AND f.workspace_id = a.workspace_id
          AND f.node_id = a.node_id AND f.item_index IN (a.place, ${WHOLE_STEP})
        ORDER BY f.item_index DESC LIMIT 1)
      LIMIT 1
    ) found ON true
    CROSS JOIN LATERAL (
      SELECT octet_length(found.output::text) AS bytes
    ) size
    WHERE a.workflow_id = ${idOf(workflowId)}::uuid
      AND a.workspace_id = ${workspaceId}::uuid AND a.node_id = ${stepId}
    ORDER BY l.number, a.place`;
}
