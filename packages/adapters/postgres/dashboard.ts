import {
  type PublishedWorkflow,
  publishedWorkflow,
  type WorkflowDraft,
  workflowDraft,
} from "@z8x/core/contracts";
import type { Database } from "./client";
import type { WorkflowScope } from "./drafts";
import { Prisma, type RunStatus } from "./generated/client";
import { idOf } from "./runs-by-hand";
import { type StoppedBecause, stoppedBecause } from "./stopped";

const { sql } = Prisma;

/** What the dashboard shows above everything else. */
export interface DashboardWorkflow {
  name: string;
  timeZone: string;
  isPublished: boolean;
  /** Why it starts nothing now. */
  stopped: StoppedBecause | null;
  /** The live version, or what is being built if none was ever published. */
  steps: Pick<WorkflowDraft, "steps" | "lines">;
  /** Of all time, not only of the chosen days. Null before the first run. */
  lastRunAt: Date | null;
  /** Only with a schedule. */
  nextRunAt: Date | null;
}

/** Null if the workspace has no such workflow. */
export async function readDashboardWorkflow(
  database: Database,
  { workspaceId, workflowId }: WorkflowScope,
): Promise<DashboardWorkflow | null> {
  const [found] = await database.$queryRaw<
    (Omit<DashboardWorkflow, "steps"> & { document: unknown })[]
  >`
    SELECT w.name, s.time_zone AS "timeZone",
      w.active_version_id IS NOT NULL AS "isPublished",
      ${stoppedBecause} AS stopped, coalesce(v.document, w.draft) AS document,
      (SELECT max(l.created_at) FROM run_lines l
        WHERE l.workflow_id = w.id AND l.workspace_id = w.workspace_id)
        AS "lastRunAt",
      CASE WHEN ${stoppedBecause} IS NULL THEN (
        SELECT min(t.next_run_at) FROM triggers t
        WHERE t.workflow_id = w.id AND t.workspace_id = w.workspace_id
      ) END AS "nextRunAt"
    FROM workflows w JOIN workspaces s ON s.id = w.workspace_id
    LEFT JOIN workflow_versions v ON v.id = w.active_version_id
    WHERE w.id = ${idOf(workflowId)}::uuid
      AND w.workspace_id = ${workspaceId}::uuid`;
  if (!found) return null;
  const { document, ...workflow } = found;
  const read = workflow.isPublished ? publishedWorkflow : workflowDraft;
  const { steps, lines } = read.parse(document);
  return { ...workflow, steps: { steps, lines } };
}

/** The runs that began on these days, both included, in the workspace's zone. */
export interface DashboardDays extends WorkflowScope {
  /** Such as `2026-12-24`. */
  from: string;
  to: string;
  timeZone: string;
}

const isInDays = ({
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

/** The lines of what the steps did in those runs. */
const linesIn = (days: DashboardDays) => sql`
  FROM run_lines l
  JOIN action_lines a ON a.run_id = l.run_id AND a.workflow_id = l.workflow_id
  WHERE ${isInDays(days)}`;

const tookMs = sql`(extract(epoch FROM a.finished_at - a.started_at) * 1000)`;
/** Also one that the workflow went on after. */
const isWrong = sql`(a.status = 'failed' OR a.error IS NOT NULL)`;

const worked = sql`(l.status = 'succeeded')`;
const wentWrong = sql`(l.status IN ('failed', 'done_with_errors'))`;
const isOpen = sql`(l.finished_at IS NULL)`;

export interface RunCounts {
  /** When this hour, day, week or month begins on the clock of the workspace. */
  at: string;
  worked: number;
  /** Also those that are done with errors. */
  failed: number;
  open: number;
  /** Of the runs that worked or failed, without the time that they waited. */
  activeMs: number;
  longestMs: number;
  waitedMs: number;
}

/** The runs of each hour, day, week or month that had any, the oldest first. */
export async function countRuns(
  database: Database,
  days: DashboardDays,
  unit: "hour" | "day" | "week" | "month",
): Promise<RunCounts[]> {
  return database.$queryRaw<RunCounts[]>`
    WITH waited AS (
      SELECT a.run_id, sum(${tookMs}) AS ms ${linesIn(days)}
        AND a.waited_for IS NOT NULL AND a.place <= 0
      GROUP BY a.run_id
    )
    SELECT to_char(date_trunc(${unit}, l.created_at AT TIME ZONE ${days.timeZone}),
        'YYYY-MM-DD"T"HH24:MI') AS at,
      count(*) FILTER (WHERE ${worked})::int AS worked,
      count(*) FILTER (WHERE ${wentWrong})::int AS failed,
      count(*) FILTER (WHERE ${isOpen})::int AS open,
      coalesce(sum(l.active_ms) FILTER (WHERE ${worked} OR ${wentWrong}), 0)
        ::float8 AS "activeMs",
      coalesce(max(l.active_ms) FILTER (WHERE ${worked} OR ${wentWrong}), 0)
        ::float8 AS "longestMs",
      coalesce(sum(waited.ms) FILTER (WHERE ${worked} OR ${wentWrong}), 0)
        ::float8 AS "waitedMs"
    FROM run_lines l LEFT JOIN waited ON waited.run_id = l.run_id
    WHERE ${isInDays(days)}
    GROUP BY 1 ORDER BY 1`;
}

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

const countedLines = (countBy: KeptByStep) => sql`
  a.node_id AS "stepId", a.way AS branch,
  a.kept ->> (${JSON.stringify(countBy)}::jsonb ->> a.node_id) AS kept,
  count(*) FILTER (WHERE a.status = 'succeeded')::int AS done,
  coalesce(sum(a.items), 0)::int AS items,
  coalesce(sum(a.arrived), 0)::int AS arrived, max(a.version) AS version`;

export interface StepCounts {
  stepId: string;
  /** How many runs came to it, and in how many something of it went wrong. */
  ran: number;
  failed: number;
  /** Those of the failed ones that it stopped. */
  broke: number;
  /** Of one run. Null for a trigger, which takes no time. */
  averageMs: number | null;
  /** It waits for a person or a date, so its time is no work. */
  isWait: boolean;
  /** The newest version that has lines of it here. */
  version: number;
}

/** What each step did, also steps that the workflow no longer has. */
export async function countSteps(
  database: Database,
  days: DashboardDays,
  {
    countBy,
    different,
  }: {
    countBy: KeptByStep;
    /** Kept values whose different texts to count, and what those are called. */
    different: { stepId: string; kept: string; words: string }[];
  },
): Promise<{
  steps: StepCounts[];
  lines: CountedLines[];
  /** How many different texts there were in a step, and in all with these words. */
  different: { stepId: string | null; words: string; texts: number }[];
}> {
  const [lines, failures, texts] = await Promise.all([
    // Each step has exactly one line with a place of 0 or less in a run.
    database.$queryRaw<(CountedLines & StepLines)[]>`
      SELECT ${countedLines(countBy)},
        count(*) FILTER (WHERE a.place <= 0)::int AS ran,
        coalesce(sum(${tookMs}) FILTER (WHERE a.place <= 0), 0)::float8 AS ms,
        bool_or(a.started_at IS NOT NULL) AS "takesTime",
        bool_or(a.place > 0) AS "hasMany",
        bool_or(a.waited_for IS NOT NULL) AS "isWait"
      ${linesIn(days)} GROUP BY 1, 2, 3`,
    database.$queryRaw<{ stepId: string; failed: number; broke: number }[]>`
      SELECT a.node_id AS "stepId", count(DISTINCT a.run_id)::int AS failed,
        count(DISTINCT a.run_id) FILTER (WHERE a.status = 'failed')::int
          AS broke
      ${linesIn(days)} AND ${isWrong} GROUP BY a.node_id`,
    different.length === 0
      ? []
      : database.$queryRaw<
          { stepId: string | null; words: string; texts: number }[]
        >`
          SELECT "stepId", words, count(DISTINCT trim(one))::int AS texts FROM (
            SELECT DISTINCT d."stepId", d.words,
              lower(a.kept ->> d.kept) AS list
            FROM run_lines l JOIN action_lines a
              ON a.run_id = l.run_id AND a.workflow_id = l.workflow_id
            JOIN jsonb_to_recordset(${JSON.stringify(different)}::jsonb)
              AS d("stepId" text, kept text, words text)
              ON d."stepId" = a.node_id
            WHERE ${isInDays(days)} AND a.status = 'succeeded'
          ) lists, string_to_table(list, ',') AS one
          WHERE trim(one) <> ''
          GROUP BY GROUPING SETS (("stepId", words), (words))`,
  ]);
  const byStep = [...Map.groupBy(lines, ({ stepId }) => stepId)];
  const many = byStep.flatMap(([stepId, of]) =>
    of.some(({ hasMany }) => hasMany) ? [stepId] : [],
  );
  // A step with a line for each email takes as long as all of them together.
  const spans =
    many.length === 0
      ? []
      : await database.$queryRaw<{ stepId: string; ms: number }[]>`
          SELECT "stepId", sum(ms)::float8 AS ms FROM (
            SELECT a.node_id AS "stepId", extract(epoch FROM
              max(a.finished_at) - min(a.started_at)) * 1000 AS ms
            ${linesIn(days)} AND a.node_id = ANY(${many})
            GROUP BY a.node_id, a.run_id
          ) one GROUP BY "stepId"`;
  const spanOf = new Map(spans.map(({ stepId, ms }) => [stepId, ms]));
  const failuresOf = new Map(failures.map((one) => [one.stepId, one]));

  return {
    steps: byStep.map(([stepId, of]) => {
      const total = (name: "ran" | "ms") =>
        of.reduce((sum, line) => sum + line[name], 0);
      const { failed = 0, broke = 0 } = failuresOf.get(stepId) ?? {};
      const ran = total("ran");
      const takesTime = ran > 0 && of.some(({ takesTime }) => takesTime);
      return {
        stepId,
        ran,
        failed,
        broke,
        averageMs: takesTime ? (spanOf.get(stepId) ?? total("ms")) / ran : null,
        isWait: of.some(({ isWait }) => isWait),
        version: Math.max(...of.map(({ version }) => version)),
      };
    }),
    lines,
    different: texts,
  };
}

interface StepLines {
  ran: number;
  ms: number;
  takesTime: boolean;
  hasMany: boolean;
  isWait: boolean;
}

export interface FailureReason {
  stepId: string;
  /** Null if nobody knows why. */
  reason: string | null;
  times: number;
  /** The workflow went on each time. */
  wentOn: boolean;
}

/** Each reason once, the most frequent first. */
export async function listReasons(
  database: Database,
  days: DashboardDays,
  { atMost }: { atMost: number },
): Promise<FailureReason[]> {
  return database.$queryRaw<FailureReason[]>`
    SELECT a.node_id AS "stepId", a.error AS reason, count(*)::int AS times,
      bool_and(a.status = 'succeeded') AS "wentOn"
    ${linesIn(days)} AND ${isWrong}
    GROUP BY a.node_id, a.error
    ORDER BY times DESC, max(a.finished_at) DESC, a.node_id, a.error
    LIMIT ${atMost}`;
}

/** The saved steps of some versions, by their numbers, for steps that are gone. */
export async function readVersions(
  database: Database,
  { workspaceId, workflowId }: WorkflowScope,
  numbers: number[],
): Promise<Map<number, PublishedWorkflow>> {
  if (numbers.length === 0) return new Map();
  const found = await database.workflowVersion.findMany({
    where: {
      workspaceId,
      workflowId: idOf(workflowId) ?? undefined,
      number: { in: numbers },
    },
    select: { number: true, document: true },
  });
  return new Map(
    found.map(({ number, document }) => [
      number,
      publishedWorkflow.parse(document),
    ]),
  );
}

// ------------------------------------------------------------ The latest runs

export interface DashboardRun {
  id: string;
  /** The chosen value, or the number, such as “#12”. */
  name: string;
  status: RunStatus;
  startedAt: Date | null;
  finishedAt: Date | null;
  activeMs: number;
  /** How long it waited for a person or a date. */
  waitedMs: number;
  /** The step where something went wrong last, and how much of it went well. */
  wrong: { stepId: string; done: number; all: number } | null;
  /** Its content was deleted, and only its line is left. */
  isGone: boolean;
}

/** Runs that began together, such as those of one look at a sheet. */
export interface RunGroup {
  createdAt: Date;
  startStepId: string;
  /** The run that was split to make them. */
  parentRunId: string | null;
  /** How many there are, and how many of them worked, failed and go on. */
  size: number;
  worked: number;
  failed: number;
  open: number;
  startedAt: Date | null;
  /** Null while one of them goes on. */
  finishedAt: Date | null;
  longestMs: number;
  /** The first of them, in the order of their numbers. */
  runs: DashboardRun[];
  /** What their trigger gave, if there are several. */
  started: CountedLines[];
}

export type RunsShown = "all" | "worked" | "failed";

const isShown: Record<RunsShown, Prisma.Sql> = {
  all: sql`true`,
  worked,
  failed: wentWrong,
};

/** The newest groups first. A page after the last gives the last. */
export async function listRunGroups(
  database: Database,
  days: DashboardDays,
  {
    show,
    page,
    pageSize,
    runsPerGroup,
    countBy,
  }: {
    /** Groups in which at least one run is like this. */
    show: RunsShown;
    page: number;
    pageSize: number;
    runsPerGroup: number;
    countBy: KeptByStep;
  },
): Promise<{
  groups: RunGroup[];
  page: number;
  /** Of all pages. */
  allGroups: number;
  allRuns: number;
}> {
  const shown = isShown[show];
  const groups = sql`FROM run_lines l WHERE ${isInDays(days)}
    GROUP BY l.created_at, l.parent_run_id, l.start_node
    HAVING count(*) FILTER (WHERE ${shown}) > 0`;
  const [counted] = await database.$queryRaw<
    { groups: number; runs: number }[]
  >`
    SELECT count(*)::int AS groups, coalesce(sum(runs), 0)::int AS runs
    FROM (SELECT count(*) FILTER (WHERE ${shown}) AS runs ${groups}) g`;
  const { groups: allGroups = 0, runs: allRuns = 0 } = counted ?? {};
  const pages = Math.max(1, Math.ceil(allGroups / pageSize));
  const at = Math.min(Math.max(1, page), pages);

  const found = await database.$queryRaw<Omit<RunGroup, "runs" | "started">[]>`
    SELECT l.created_at AS "createdAt", l.start_node AS "startStepId",
      l.parent_run_id::text AS "parentRunId", count(*)::int AS size,
      count(*) FILTER (WHERE ${worked})::int AS worked,
      count(*) FILTER (WHERE ${wentWrong})::int AS failed,
      count(*) FILTER (WHERE ${isOpen})::int AS open,
      min(l.started_at) AS "startedAt",
      CASE WHEN bool_and(l.finished_at IS NOT NULL)
        THEN max(l.finished_at) END AS "finishedAt",
      max(l.active_ms)::float8 AS "longestMs"
    ${groups}
    ORDER BY l.created_at DESC, l.parent_run_id NULLS LAST, l.start_node
    LIMIT ${pageSize} OFFSET ${(at - 1) * pageSize}`;
  const [runs, started] = await Promise.all([
    readGroupRuns(database, days, found, runsPerGroup),
    readStarts(database, days, found, countBy),
  ]);
  return {
    groups: found.map((group, index) => ({
      ...group,
      runs: runs.filter(({ group }) => group === index).map(({ run }) => run),
      started: started.filter(({ group }) => group === index),
    })),
    page: at,
    allGroups,
    allRuns,
  };
}

type Found = Omit<RunGroup, "runs" | "started">;

/** The runs `l` of the groups `g`. */
const ofGroups = ({ workspaceId, workflowId }: DashboardDays) => sql`(
  l.workflow_id = ${idOf(workflowId)}::uuid
  AND l.workspace_id = ${workspaceId}::uuid AND l.created_at = g."createdAt"
  AND l.start_node = g."startStepId"
  AND l.parent_run_id IS NOT DISTINCT FROM g."parentRunId")`;

const groupsAs = (groups: Found[]) => sql`jsonb_to_recordset(${JSON.stringify(
  groups.map((group, index) => ({ ...group, index })),
)}::jsonb) AS g(index int, "createdAt" timestamptz, "startStepId" text,
  "parentRunId" uuid)`;

async function readGroupRuns(
  database: Database,
  days: DashboardDays,
  groups: Found[],
  atMost: number,
): Promise<{ group: number; run: DashboardRun }[]> {
  if (groups.length === 0) return [];
  const rows = await database.$queryRaw<(DashboardRun & { group: number })[]>`
    SELECT g.index AS "group", l.run_id::text AS id,
      coalesce(l.name, '#' || l.number) AS name,
      -- The run knows better while it goes on.
      coalesce(r.status, l.status)::text AS status,
      coalesce(r.started_at, l.started_at) AS "startedAt",
      coalesce(r.finished_at, l.finished_at) AS "finishedAt",
      coalesce(r.active_ms, l.active_ms) AS "activeMs",
      coalesce(waited.ms, 0)::float8 AS "waitedMs", wrong.step AS wrong,
      r.id IS NULL AS "isGone"
    FROM ${groupsAs(groups)}
    CROSS JOIN LATERAL (
      SELECT * FROM run_lines l WHERE ${ofGroups(days)}
      ORDER BY l.number LIMIT ${atMost}
    ) l
    LEFT JOIN runs r ON r.id = l.run_id AND r.workspace_id = l.workspace_id
    LEFT JOIN LATERAL (
      SELECT sum(${tookMs}) AS ms FROM action_lines a WHERE a.run_id = l.run_id
        AND a.waited_for IS NOT NULL AND a.place <= 0
    ) waited ON true
    LEFT JOIN LATERAL (
      SELECT jsonb_build_object('stepId', a.node_id, 'all', count(*), 'done',
        count(*) FILTER (WHERE a.status = 'succeeded')) AS step
      FROM action_lines a WHERE a.run_id = l.run_id
      GROUP BY a.node_id
      HAVING bool_or(${isWrong})
      ORDER BY bool_or(a.status = 'failed') DESC, max(a.finished_at) DESC
      LIMIT 1
    ) wrong ON l.status IN ('failed', 'done_with_errors')
    ORDER BY g.index, l.number`;
  return rows.map(({ group, ...run }) => ({ group, run }));
}

/** Says for “3 rows changed” what the trigger gave to these runs. */
async function readStarts(
  database: Database,
  days: DashboardDays,
  groups: Found[],
  countBy: KeptByStep,
): Promise<(CountedLines & { group: number })[]> {
  if (!groups.some(({ size }) => size > 1)) return [];
  return database.$queryRaw<(CountedLines & { group: number })[]>`
    SELECT g.index AS "group", ${countedLines(countBy)}
    FROM ${groupsAs(groups)} JOIN run_lines l ON ${ofGroups(days)}
    JOIN action_lines a ON a.run_id = l.run_id AND a.node_id = l.start_node
      AND a.place <= 0
    GROUP BY 1, 2, 3, 4`;
}
