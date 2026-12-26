import {
  type InFlight,
  type PublishedWorkflow,
  publishedWorkflow,
  type SavedError,
  type SavedStep,
} from "@z8x/core/contracts";
import { isOpenApproval } from "./approvals";
import type { Database } from "./client";
import { Prisma, type RunStatus } from "./generated/client";
import { isDue } from "./history/due";
import { canStart } from "./kept-events";
import { idOf } from "./runs-by-hand";
import {
  hasWorker,
  isUnusedEvent,
  mayGoOn,
  type StoppedBecause,
  stoppedBecause,
} from "./stopped";

export type { RunStatus } from "./generated/client";

const { sql } = Prisma;

export interface RunSummary {
  id: string;
  workflowId: string;
  workflowName: string;
  /**
   * What tells it apart from the others of its workflow: the value that the
   * workflow chose, or its number, such as “#12”. Null until it has one. Tests and
   * kept events never get one.
   */
  ownName: string | null;
  /** The history is behind the run, so `ownName` may still change. */
  isNameComing: boolean;
  /** Of the workspace. */
  timeZone: string;
  status: RunStatus;
  /** Why it may not go on now, although no worker has it. */
  held: StoppedBecause | null;
  /** Started to try a draft. */
  isTest: boolean;
  /** Which item it goes on with, counted from 0. Null unless a split made it. */
  splitItem: number | null;
  createdAt: Date;
  startedAt: Date | null;
  finishedAt: Date | null;
}

/** What has become of one step so far, without its data. */
export interface StepProgress {
  stepId: string;
  /** Null while only some of its items have a row of their own. */
  status: SavedStep["status"] | null;
  /** On a step that succeeded, it means that some of its items failed. */
  error: SavedError | null;
  attempts: number;
  startedAt: Date | null;
  finishedAt: Date | null;
  /** Items that were sent one by one. */
  sent: number;
  /** Items that a person has to say something about. */
  unsure: number;
}

/** Why an event was kept: its workflow was stopped, or the month was used up. */
export type KeptBecause = "failures" | "unpaid" | "limit";

export interface RunProgress extends RunSummary {
  versionId: string;
  /** Null when the caller said that it already has this version. */
  document: PublishedWorkflow | null;
  startStepId: string;
  /** The number of its version. */
  version: number;
  /** The one it began with, if it went on with a newer version after a pause. */
  firstVersion: number | null;
  /** Why its event did not start it at once. It says so also after it ran. */
  keptBecause: KeptBecause | null;
  /** An event that was kept, but the step that it started no longer exists. */
  isLost: boolean;
  /** The run that was split to make this one, which cannot be run again alone. */
  parentRunId: string | null;
  /** The steps that the runs before the split have done. */
  doneBefore: string[];
  /** The runs that a split has made of this one. */
  parts: { all: number; open: number; failed: number };
  /** The question that somebody can answer now. */
  openApprovalId: string | null;
  /** Its workflow was closed, so nothing of it can run again. */
  isClosed: boolean;
  stopRequested: boolean;
  /** When a run in the queue goes on, such as after a failed try. */
  wakeAt: Date;
  inFlight: InFlight | null;
  steps: StepProgress[];
}

/** One run, or the latest one of a workflow. */
export type RunPlace = { workspaceId: string } & (
  | { runId: string; workflowId?: never }
  | { workflowId: string; runId?: never }
);

/** Held in the same cases in which the queue leaves a run out: see `dueRuns`. */
const held = sql`CASE
  WHEN r.status IN ('queued', 'waiting', 'running', 'kept')
    AND NOT ${hasWorker} AND NOT ${mayGoOn}
  THEN ${stoppedBecause} END`;

const ownName = sql`coalesce(l.name, '#' || l.number)`;

const summary = sql`r.id::text, r.workflow_id::text AS "workflowId",
  w.name AS "workflowName", ${ownName} AS "ownName", ${isDue} AS "isNameComing",
  s.time_zone AS "timeZone", r.status::text AS status, ${held} AS held,
  v.is_private AS "isTest", r.created_at AS "createdAt",
  r.started_at AS "startedAt", r.finished_at AS "finishedAt",
  r.split_item AS "splitItem"`;

const openParts = sql`(SELECT count(*)::int FROM runs p
  WHERE p.parent_run_id = r.id AND p.workspace_id = r.workspace_id
    AND p.finished_at IS NULL)`;

const joined = sql`
  JOIN workflows w ON w.id = r.workflow_id
  JOIN workspaces s ON s.id = r.workspace_id
  JOIN workflow_versions v ON v.id = r.workflow_version_id
  LEFT JOIN run_lines l
    ON l.run_id = r.id AND l.workspace_id = r.workspace_id`;

const latestOf = (workflowId: Prisma.Sql) => sql`(
  SELECT r.id FROM runs r
  WHERE r.workflow_id = ${workflowId} AND NOT ${isUnusedEvent}
  -- The runs of a split are as old as each other. The latest is at work.
  ORDER BY r.created_at DESC, r.started_at DESC NULLS LAST, r.split_item, r.id DESC
  LIMIT 1)`;

// ------------------------------------------------------------------ The list

/** The runs of a split are as old as each other, and follow its items. */
const newestFirst = sql`r.created_at DESC, r.split_item, r.id DESC`;

/** The newest runs come first. A page after the last gives the last. */
export async function listRuns(
  database: Database,
  {
    workspaceId,
    status,
    workflowId,
    parentRunId = null,
    page,
    pageSize,
  }: {
    workspaceId: string;
    status: RunStatus | null;
    workflowId: string | null;
    /** Only the runs that a split has made of this one. */
    parentRunId?: string | null;
    page: number;
    pageSize: number;
  },
): Promise<{ runs: RunSummary[]; page: number; pages: number }> {
  const where = sql`r.workspace_id = ${workspaceId}::uuid
    ${status === null ? Prisma.empty : sql`AND r.status = ${status}::run_status`}
    ${workflowId === null ? Prisma.empty : sql`AND r.workflow_id = ${idOf(workflowId)}::uuid`}
    ${parentRunId === null ? Prisma.empty : sql`AND r.parent_run_id = ${idOf(parentRunId)}::uuid`}`;
  const [counted] = await database.$queryRaw<{ runs: number }[]>`
    SELECT count(*)::int AS runs FROM runs r WHERE ${where}`;
  const pages = Math.max(1, Math.ceil((counted?.runs ?? 0) / pageSize));
  const shown = Math.min(Math.max(1, page), pages);
  // Picks the page first, so that only its runs are joined.
  const runs = await database.$queryRaw<RunSummary[]>`
    SELECT ${summary} FROM (
      SELECT * FROM runs r WHERE ${where}
      ORDER BY ${newestFirst}
      LIMIT ${pageSize} OFFSET ${(shown - 1) * pageSize}
    ) r ${joined}
    ORDER BY ${newestFirst}`;
  return { runs, page: shown, pages };
}

export interface RunStats {
  total: number;
  succeeded: number;
  doneWithErrors: number;
  failed: number;
  running: number;
  /** Of the runs that succeeded. Null when none did. */
  averageMs: number | null;
  /** The steps that failed in the most runs, whether whole or for some items. */
  failing: { stepName: string; workflowName: string; runs: number }[];
}

const STEPS_SHOWN = 5;

/** The numbers above the list, over the last `days`. */
export async function runStats(
  database: Database,
  { workspaceId, days }: { workspaceId: string; days: number },
): Promise<RunStats> {
  const isRecent = sql`r.workspace_id = ${workspaceId}::uuid
    AND r.created_at >= now() - ${days}::int * interval '1 day'`;
  const [numbers, failing] = await Promise.all([
    database.$queryRaw<Omit<RunStats, "failing">[]>`
      SELECT count(*)::int AS total,
        count(*) FILTER (WHERE r.status = 'succeeded')::int AS succeeded,
        count(*) FILTER (WHERE r.status = 'done_with_errors')::int
          AS "doneWithErrors",
        count(*) FILTER (WHERE r.status = 'failed')::int AS failed,
        count(*) FILTER (WHERE r.status = 'running')::int AS running,
        (extract(epoch FROM avg(r.finished_at - r.started_at)
          FILTER (WHERE r.status = 'succeeded')) * 1000)::float8 AS "averageMs"
      FROM runs r WHERE ${isRecent} AND NOT ${isUnusedEvent}`,
    // The name comes from the latest version in which the step failed.
    database.$queryRaw<RunStats["failing"]>`
      WITH failing AS (
        SELECT r.workflow_id, f.node_id, count(*)::int AS runs,
          (array_agg(r.workflow_version_id ORDER BY r.created_at DESC))[1]
            AS version_id
        FROM runs r JOIN run_steps f ON f.run_id = r.id
        WHERE ${isRecent} AND r.status IN ('failed', 'done_with_errors')
          AND f.workspace_id = r.workspace_id AND f.item_index = -1
          AND (f.status = 'failed' OR f.error IS NOT NULL)
        GROUP BY r.workflow_id, f.node_id
        ORDER BY runs DESC, r.workflow_id, f.node_id LIMIT ${STEPS_SHOWN}
      )
      SELECT f.runs, w.name AS "workflowName", coalesce((
          SELECT step ->> 'name' FROM jsonb_array_elements(v.document -> 'steps')
            AS step WHERE step ->> 'id' = f.node_id
        ), f.node_id) AS "stepName"
      FROM failing f JOIN workflows w ON w.id = f.workflow_id
      JOIN workflow_versions v ON v.id = f.version_id
      ORDER BY f.runs DESC, f.workflow_id, f.node_id`,
  ]);
  const [found] = numbers;
  if (!found) throw new Error("Counting the runs gave no row");
  return { ...found, failing };
}

/** The workflows to filter by, in the order of their names. */
export async function listWorkflowNames(
  database: Database,
  { workspaceId }: { workspaceId: string },
): Promise<{ id: string; name: string }[]> {
  return database.workflow.findMany({
    where: { workspaceId },
    select: { id: true, name: true },
    orderBy: [{ name: "asc" }, { id: "asc" }],
  });
}

// ------------------------------------------------------------------- One run

/** A row that says that something may have been sent, and nobody knows. */
export const isUnsure = sql`(
  f.item_index >= 0 AND f.status = 'waiting' AND f.error ->> 'kind' = 'unknown')`;

/** The steps that went well in the runs before a split, and what started them. */
const doneBefore = sql`coalesce((
  WITH RECURSIVE before AS (
    SELECT p.id, p.parent_run_id, p.start_node FROM runs p
    WHERE p.id = r.parent_run_id AND p.workspace_id = r.workspace_id
    UNION ALL
    SELECT p.id, p.parent_run_id, p.start_node FROM before JOIN runs p
      ON p.id = before.parent_run_id AND p.workspace_id = r.workspace_id
  )
  SELECT jsonb_agg(DISTINCT done.step_id) FROM (
    SELECT start_node AS step_id FROM before
    UNION ALL
    SELECT f.node_id FROM before JOIN run_steps f
      ON f.run_id = before.id AND f.workspace_id = r.workspace_id
    WHERE f.item_index = -1 AND f.status = 'succeeded' AND f.error IS NULL
  ) done), '[]')`;

/**
 * How far a run is, without the data of its steps, so that it can be read again
 * and again while the run goes on. Null if the workspace has no such run.
 */
export async function readRunProgress(
  database: Database,
  place: RunPlace,
  { knownVersionId = null }: { knownVersionId?: string | null } = {},
): Promise<RunProgress | null> {
  const id =
    place.runId === undefined
      ? latestOf(sql`${idOf(place.workflowId)}::uuid`)
      : sql`${idOf(place.runId)}::uuid`;
  const [found] = await database.$queryRaw<
    (Omit<RunProgress, "document" | "steps"> & {
      document: unknown;
      steps: (Omit<StepProgress, "startedAt" | "finishedAt"> & {
        startedAt: string | null;
        finishedAt: string | null;
      })[];
    })[]
  >`
    SELECT ${summary}, v.id::text AS "versionId", v.number AS version,
      r.first_version AS "firstVersion", r.kept_because AS "keptBecause",
      r.status = 'kept' AND NOT ${canStart(sql`r`)} AS "isLost",
      CASE WHEN v.id IS DISTINCT FROM ${knownVersionId}::uuid
        THEN v.document END AS document,
      r.start_node AS "startStepId", r.parent_run_id::text AS "parentRunId",
      ${doneBefore} AS "doneBefore",
      (SELECT jsonb_build_object('all', count(*), 'open',
          count(*) FILTER (WHERE p.finished_at IS NULL),
          'failed', count(*) FILTER (
            WHERE p.status IN ('failed', 'done_with_errors')))
        FROM runs p WHERE p.parent_run_id = r.id
          AND p.workspace_id = r.workspace_id) AS parts,
      (SELECT a.id::text FROM approvals a
        WHERE a.run_id = r.id AND a.workspace_id = r.workspace_id
          AND ${isOpenApproval} LIMIT 1) AS "openApprovalId",
      w.closed_at IS NOT NULL AS "isClosed",
      r.stop_requested AS "stopRequested", r.wake_at AS "wakeAt",
      r.in_flight AS "inFlight",
      coalesce((SELECT jsonb_agg(step) FROM (
        SELECT f.node_id AS "stepId",
          max(f.status::text) FILTER (WHERE f.item_index = -1) AS status,
          -- Until the whole step has a row, what its first open item says.
          coalesce(
            jsonb_agg(f.error) FILTER (WHERE f.item_index = -1) -> 0,
            jsonb_agg(f.error ORDER BY f.item_index)
              FILTER (WHERE f.status = 'waiting' AND f.error IS NOT NULL) -> 0
          ) AS error,
          max(f.attempts) AS attempts, min(f.started_at) AS "startedAt",
          max(f.finished_at) FILTER (WHERE f.item_index = -1) AS "finishedAt",
          count(*) FILTER (
            WHERE f.item_index >= 0 AND f.status = 'succeeded') AS sent,
          count(*) FILTER (WHERE ${isUnsure}) AS unsure
        FROM run_steps f
        WHERE f.run_id = r.id AND f.workspace_id = r.workspace_id
        GROUP BY f.node_id
      ) step), '[]') AS steps
    FROM runs r ${joined}
    WHERE r.id = ${id} AND r.workspace_id = ${place.workspaceId}::uuid`;
  if (!found) return null;
  const steps = found.steps.map((step) => ({
    ...step,
    startedAt: asDate(step.startedAt),
    finishedAt: asDate(step.finishedAt),
  }));
  return {
    ...found,
    document:
      found.document === null ? null : publishedWorkflow.parse(found.document),
    steps: withLeftInFlight(steps, leftInFlight(found)),
  };
}

/**
 * What a worker was sending when it died, if the run was stopped before another
 * one could take it. All of it may have arrived, and no row says so.
 */
export function leftInFlight({
  finishedAt,
  inFlight,
}: Pick<RunProgress, "finishedAt" | "inFlight">):
  | (InFlight & { error: SavedError })
  | null {
  if (!finishedAt || !inFlight) return null;
  const message =
    "The run was stopped while this was being sent, so it may or may not have arrived";
  return { ...inFlight, error: { kind: "unknown", message } };
}

function withLeftInFlight(
  steps: StepProgress[],
  left: ReturnType<typeof leftInFlight>,
): StepProgress[] {
  if (!left) return steps;
  const { stepId, itemIndexes, error } = left;
  const before = steps.find((step) => step.stepId === stepId);
  return [
    ...steps.filter((step) => step !== before),
    {
      stepId,
      attempts: 1,
      startedAt: null,
      finishedAt: null,
      sent: 0,
      ...before,
      status: "waiting",
      error,
      unsure: (before?.unsure ?? 0) + itemIndexes.length,
    },
  ];
}

/** A date inside JSON arrives as text. */
const asDate = (text: string | null) => (text === null ? null : new Date(text));

/** What changes without a `NOTIFY`, such as a worker that takes the run. */
export type RunGlance = Pick<
  RunProgress,
  "id" | "status" | "held" | "stopRequested" | "ownName" | "isNameComing"
> & { openParts: number };

/**
 * Looks at many runs at once, for the changes that nobody is told about. The
 * answers come in the order of the places, with null for a run that is not there.
 */
export async function glanceAtRuns(
  database: Database,
  places: RunPlace[],
): Promise<(RunGlance | null)[]> {
  const asked = places.map(({ workspaceId, runId, workflowId }, at) => ({
    at,
    workspaceId,
    runId: idOf(runId ?? ""),
    workflowId: idOf(workflowId ?? ""),
  }));
  const found = await database.$queryRaw<(RunGlance & { at: number })[]>`
    SELECT x.at, r.id::text, r.status::text AS status, ${held} AS held,
      ${ownName} AS "ownName", ${isDue} AS "isNameComing",
      r.stop_requested AS "stopRequested", ${openParts} AS "openParts"
    FROM jsonb_to_recordset(${JSON.stringify(asked)}::jsonb)
      AS x(at int, "workspaceId" uuid, "runId" uuid, "workflowId" uuid)
    JOIN runs r ON r.workspace_id = x."workspaceId"
      AND r.id = coalesce(x."runId", ${latestOf(sql`x."workflowId"`)})
    ${joined}`;
  const answers = new Map(found.map(({ at, ...glance }) => [at, glance]));
  return places.map((_, at) => answers.get(at) ?? null);
}
