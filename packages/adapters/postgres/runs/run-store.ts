import {
  type ClaimedRun,
  type ClaimRequest,
  type LoadedRun,
  publishedWorkflow,
  type RunClaim,
  type RunPause,
  type RunSave,
  type RunStore,
  type SaveAnswer,
  type SavedStep,
} from "@z8x/core/contracts";
import { limits } from "@z8x/core/limits";
import { WORK_CHANNEL } from "../channels";
import type { Database } from "../client";
import { Prisma } from "../generated/client";
import { mayGoOn } from "../stopped";
import { listenForWork, RUN_CHANNEL } from "./channel";
import { toPostgresJson } from "./json";

const { sql } = Prisma;

/**
 * The queue and the step results, in one database.
 *
 * @param url the same database, for the connection that listens for work
 */
export function postgresRunStore(database: Database, url: string): RunStore {
  return {
    onWork: async (callback) => listenForWork(url, callback),

    async claimRuns(request) {
      // Most looks find nothing, so they cost one trip instead of a transaction.
      const [look] = await database.$queryRaw<{ isAnyDue: boolean }[]>`
        SELECT EXISTS (SELECT 1 ${dueRuns}) AS "isAnyDue"`;
      if (!look?.isAnyDue) return [];
      const [, claimed] = await database.$transaction([
        database.$queryRaw(takeTurnToClaim),
        database.$queryRaw<ClaimedRun[]>(claimQuery(request)),
      ]);
      return claimed.map((run) => ({ ...run, workerId: request.workerId }));
    },

    async loadRun(claim, { withWorkflow }) {
      const [run] = await database.$queryRaw<RunRow[]>(
        loadQuery(claim, withWorkflow),
      );
      if (!run) return null;
      const { document, steps, ...values } = run;
      return {
        ...values,
        workflow: document === null ? null : publishedWorkflow.parse(document),
        steps: steps.map((step) => ({
          ...step,
          startedAt: asDate(step.startedAt),
          finishedAt: asDate(step.finishedAt),
        })),
        // Runs that continue after a split or a question are not built yet.
        split: null,
        approval: null,
      };
    },

    async saveResults(claim, save, next) {
      const isPause = "pause" in next;
      const change = isPause
        ? pauseChange(next.pause)
        : sql`claim_expires_at = now() + ${next.claimForMs} * interval '1 millisecond'`;
      return firstAnswer(
        await database.$queryRaw<{ stopRequested: boolean }[]>(
          saveQuery(claim, save, change, {
            isProgress: isPause || save.steps.length > 0,
          }),
        ),
      );
    },

    async finishRun(claim, save, end) {
      if (end.split.length > 0) throw new Error("Splitting is not built yet");
      const change = sql`
        status = ${end.status}::run_status, finished_at = now(),
        claimed_by = NULL, claim_expires_at = NULL`;
      return firstAnswer(
        await database.$queryRaw<{ stopRequested: boolean }[]>(
          saveQuery(claim, { ...save, inFlight: null }, change, {
            isProgress: true,
            alsoDo: end.status === "failed" ? pauseAfterFailures : undefined,
          }),
        ),
      );
    },
  };
}

/** The lock's number: any that no other lock of ours uses. */
export const CLAIM_LOCK = 7_318_001;

/**
 * One worker claims at a time. Two that count the running runs at the same
 * moment would both find room for one more, and pass the limits.
 *
 * A worker that freezes while it holds this lock would stop every other one. So
 * Postgres ends the transaction of a worker that says nothing for two seconds.
 */
const takeTurnToClaim = sql`
  SELECT set_config('idle_in_transaction_session_timeout', '2s', true),
    pg_advisory_xact_lock(${CLAIM_LOCK}::bigint)::text`;

/** A run whose claim ran out is due as well, because its worker is gone. */
const isDue = sql`(
  (r.status IN ('queued', 'waiting') AND r.wake_at <= now())
  OR (r.status = 'running'
      AND (r.claim_expires_at IS NULL OR r.claim_expires_at < now())))`;

/**
 * The runs that are due, without the ones that are held. A run is held only while
 * no worker has it, so one that is running when its workflow is paused goes on
 * until it ends or has to wait.
 */
const dueRuns = sql`
  FROM runs r
  JOIN workflows w ON w.id = r.workflow_id
  JOIN workspaces s ON s.id = r.workspace_id
  JOIN workflow_versions v ON v.id = r.workflow_version_id
  WHERE ${isDue} AND ${mayGoOn}`;

/**
 * Picks runs in three steps: what is due, what the limits leave room for, and
 * whose turn it is. A workspace that has little running goes first, so one with
 * thousands of runs waiting cannot hold up the others.
 *
 * A run that has begun goes before one that has not.
 */
function claimQuery(request: ClaimRequest): Prisma.Sql {
  return sql`
    WITH busy AS (
      SELECT workspace_id, workflow_id, count(*) AS runs FROM runs
      WHERE status = 'running' AND claim_expires_at >= now()
      GROUP BY workspace_id, workflow_id
    ),
    busy_workspaces AS (
      SELECT workspace_id, sum(runs) AS runs FROM busy GROUP BY workspace_id
    ),
    due AS (
      SELECT r.id, r.workspace_id, r.workflow_id, r.wake_at, r.created_at,
        r.started_at IS NULL AS is_new,
        row_number() OVER (
          PARTITION BY r.workflow_id
          ORDER BY r.started_at IS NULL, r.wake_at, r.created_at, r.id
        ) AS place
      ${dueRuns}
    ),
    allowed AS (
      SELECT due.*,
        coalesce(b.runs, 0) + row_number() OVER (
          PARTITION BY due.workspace_id
          ORDER BY due.is_new, due.wake_at, due.created_at, due.id
        ) AS turn
      FROM due
      JOIN workflows w ON w.id = due.workflow_id
      LEFT JOIN busy ON busy.workflow_id = due.workflow_id
      LEFT JOIN busy_workspaces b ON b.workspace_id = due.workspace_id
      WHERE due.place + coalesce(busy.runs, 0)
        <= coalesce(w.runs_at_once, ${request.runsAtOncePerWorkflow})
    ),
    picked AS (
      SELECT r.id FROM runs r JOIN allowed ON allowed.id = r.id
      WHERE allowed.turn <= ${request.runsAtOncePerWorkspace} AND ${isDue}
      ORDER BY allowed.turn, allowed.is_new, allowed.wake_at, allowed.created_at
      LIMIT ${request.atMost}
      FOR UPDATE OF r SKIP LOCKED
    )
    UPDATE runs SET
      status = 'running',
      claimed_by = ${request.workerId},
      claim_expires_at = now() + ${request.claimForMs} * interval '1 millisecond',
      attempts = attempts + 1,
      started_at = coalesce(started_at, now()),
      told_at = NULL
    FROM picked WHERE runs.id = picked.id
    RETURNING runs.id AS "runId", runs.workspace_id AS "workspaceId",
      runs.workflow_id AS "workflowId",
      runs.workflow_version_id AS "workflowVersionId"`;
}

/**
 * The claim, checked in the same statement as whatever it protects. A worker that
 * froze can take its own run again while its first copy still goes on. If the run
 * was moved in between, the version tells the two apart.
 */
const isHeldBy = (claim: RunClaim) => sql`
  r.id = ${claim.runId}::uuid AND r.workspace_id = ${claim.workspaceId}::uuid
  AND r.claimed_by = ${claim.workerId} AND r.status = 'running'
  AND r.workflow_version_id = ${claim.workflowVersionId}::uuid`;

type RunRow = Omit<LoadedRun, "workflow" | "steps" | "split" | "approval"> & {
  document: unknown;
  steps: (Omit<SavedStep, "startedAt" | "finishedAt"> & {
    startedAt: string | null;
    finishedAt: string | null;
  })[];
};

/** A date inside JSON arrives as text. */
const asDate = (text: string | null) => (text === null ? null : new Date(text));

/** Everything a run needs, in one trip. */
function loadQuery(claim: RunClaim, withWorkflow: boolean): Prisma.Sql {
  return sql`
    SELECT
      CASE WHEN ${withWorkflow} THEN (
        SELECT v.document FROM workflow_versions v
        WHERE v.id = r.workflow_version_id AND v.workspace_id = r.workspace_id
      ) END AS document,
      r.trigger_data AS "triggerData", r.parent_run_id AS "parentRunId",
      r.start_node AS "startStepId", r.depth, r.attempts,
      r.active_ms AS "activeMs", r.in_flight AS "inFlight",
      coalesce((
        SELECT jsonb_agg(jsonb_build_object(
          'stepId', s.node_id, 'itemIndex', s.item_index, 'status', s.status,
          'output', s.output, 'origins', s.item_origins,
          'branches', s.item_branches, 'attempts', s.attempts,
          'error', s.error, 'failedSettings', s.failed_settings,
          'startedAt', s.started_at, 'finishedAt', s.finished_at))
        FROM run_steps s
        WHERE s.run_id = r.id AND s.workspace_id = r.workspace_id
      ), '[]') AS steps
    FROM runs r WHERE ${isHeldBy(claim)}`;
}

/**
 * One statement for everything, so all of it is saved or none of it. The first
 * part changes the run only if the worker still holds it. Every other part reads
 * from that first one, so without the claim they write nothing.
 */
function saveQuery(
  claim: RunClaim,
  save: RunSave,
  change: Prisma.Sql,
  {
    isProgress,
    alsoDo = Prisma.empty,
  }: {
    /** The worker is clearly not dying of this run, so stop counting. */
    isProgress: boolean;
    alsoDo?: Prisma.Sql;
  },
): Prisma.Sql {
  const steps = save.steps.map((step) => ({
    node_id: step.stepId,
    item_index: step.itemIndex,
    status: step.status,
    output: step.output,
    item_origins: step.origins,
    item_branches: step.branches,
    attempts: step.attempts,
    error: step.error,
    failed_settings: step.failedSettings,
    started_at: step.startedAt,
    finished_at: step.finishedAt,
  }));
  const keys = save.remember.flatMap(({ stepId, keys }) =>
    keys.map((key) => ({ node_id: stepId, key })),
  );
  const inFlight = save.inFlight && toPostgresJson(save.inFlight);

  return sql`
    WITH mine AS (
      UPDATE runs r SET ${change},
        in_flight = ${inFlight}::jsonb,
        active_ms = active_ms + ${Math.round(save.activeMs)}::int,
        attempts = CASE WHEN ${isProgress} THEN 0 ELSE attempts END
      WHERE ${isHeldBy(claim)}
      RETURNING r.id, r.workspace_id, r.workflow_id, r.workflow_version_id,
        r.depth, r.status, r.wake_at, r.stop_requested
    )
    ${steps.length > 0 ? saveSteps(toPostgresJson(steps)) : Prisma.empty}
    ${keys.length > 0 ? saveKeys(toPostgresJson(keys)) : Prisma.empty}
    ${save.changes.length > 0 ? saveChanges(toPostgresJson(save.changes)) : Prisma.empty}
    ${save.costUsd > 0 ? saveCost(save.costUsd) : Prisma.empty}
    ${alsoDo}
    SELECT mine.stop_requested AS "stopRequested",
      pg_notify(${RUN_CHANNEL}, mine.id::text)::text AS told,
      CASE WHEN mine.status = 'queued' AND mine.wake_at <= now()
        THEN pg_notify(${WORK_CHANNEL}, '')::text END AS woken
    FROM mine`;
}

/** Only a waiting row may change. A step that is done stays as it was saved. */
const saveSteps = (steps: string) => sql`, saved_steps AS (
  INSERT INTO run_steps (workspace_id, run_id, node_id, item_index, status,
    output, item_origins, item_branches, attempts, error, failed_settings,
    started_at, finished_at)
  SELECT mine.workspace_id, mine.id, s.node_id, s.item_index,
    s.status::step_status, s.output, s.item_origins, s.item_branches,
    s.attempts, s.error, s.failed_settings, s.started_at, s.finished_at
  FROM mine, jsonb_to_recordset(${steps}::jsonb) AS s(
    node_id text, item_index int, status text, output jsonb,
    item_origins jsonb, item_branches jsonb, attempts int, error jsonb,
    failed_settings jsonb, started_at timestamptz, finished_at timestamptz)
  ON CONFLICT (run_id, node_id, item_index) DO UPDATE SET
    status = excluded.status, output = excluded.output,
    item_origins = excluded.item_origins,
    item_branches = excluded.item_branches, attempts = excluded.attempts,
    error = excluded.error, failed_settings = excluded.failed_settings,
    started_at = excluded.started_at, finished_at = excluded.finished_at
  WHERE run_steps.status = 'waiting'
)`;

const saveKeys = (keys: string) => sql`, saved_keys AS (
  INSERT INTO remembered_items (workspace_id, workflow_id, node_id, key)
  SELECT mine.workspace_id, mine.workflow_id, k.node_id, k.key
  FROM mine, jsonb_to_recordset(${keys}::jsonb) AS k(node_id text, key text)
  ON CONFLICT DO NOTHING
)`;

const saveChanges = (changes: string) => sql`, saved_changes AS (
  INSERT INTO own_changes
    (workspace_id, workflow_id, run_id, resource, place, value, depth)
  SELECT mine.workspace_id, mine.workflow_id, mine.id, c.resource, c.place,
    coalesce(c.value, 'null'), mine.depth
  FROM mine, jsonb_to_recordset(${changes}::jsonb)
    AS c(resource text, place text, value jsonb)
)`;

const saveCost = (costUsd: number) => sql`, saved_cost AS (
  INSERT INTO usage (workspace_id, month, cost_usd)
  SELECT mine.workspace_id, date_trunc('month', now() AT TIME ZONE 'UTC')::date,
    ${costUsd}::float8::numeric
  FROM mine
  ON CONFLICT (workspace_id, month)
    DO UPDATE SET cost_usd = usage.cost_usd + excluded.cost_usd
)`;

/**
 * Pauses a workflow when this failure and the ones that ended just before it add
 * up. Those from before a person resumed it no longer count.
 */
const pauseAfterFailures = sql`, paused_workflow AS (
  UPDATE workflows w SET paused_at = now(), pause_reason = 'failures'
  FROM mine JOIN workflow_versions own ON own.id = mine.workflow_version_id
  WHERE w.id = mine.workflow_id AND w.paused_at IS NULL AND NOT own.is_private
    AND ${limits.failuresInARowBeforePause - 1} = (
      SELECT count(*) FILTER (WHERE last.status = 'failed') FROM (
        SELECT r.status FROM runs r
        JOIN workflow_versions v ON v.id = r.workflow_version_id
        WHERE r.workflow_id = mine.workflow_id AND r.id <> mine.id
          AND NOT v.is_private
          AND r.status IN ('succeeded', 'done_with_errors', 'failed')
          AND r.finished_at > coalesce(w.resumed_at, '-infinity')
        ORDER BY r.finished_at DESC
        LIMIT ${limits.failuresInARowBeforePause - 1}
      ) last)
)`;

function pauseChange(pause: RunPause): Prisma.Sql {
  if ("ask" in pause) throw new Error("Asking a person is not built yet");
  // A person may have asked it to stop during its last step. Nobody would look at
  // that again once the run has no worker.
  const change = sql`
    status = CASE WHEN r.stop_requested THEN 'stopped'
      ELSE ${pause.status} END::run_status,
    finished_at = CASE WHEN r.stop_requested THEN now() END,
    claimed_by = NULL, claim_expires_at = NULL`;
  return "wakeAt" in pause ? sql`${change}, wake_at = ${pause.wakeAt}` : change;
}

const firstAnswer = ([answer]: { stopRequested: boolean }[]): SaveAnswer => ({
  held: answer !== undefined,
  stopRequested: answer?.stopRequested ?? false,
});
