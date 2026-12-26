import {
  type ClaimedRun,
  type ClaimRequest,
  type LoadedRun,
  publishedWorkflow,
  type RunClaim,
  type RunEnd,
  type RunPause,
  type RunSave,
  type RunStore,
  type SaveAnswer,
  type SavedStep,
  WHOLE_STEP,
} from "@z8x/core/contracts";
import { limits } from "@z8x/core/limits";
import { WORK_CHANNEL } from "../channels";
import type { Database } from "../client";
import { Prisma } from "../generated/client";
import { savedKey } from "../memory";
import { thisMonth } from "../month";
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

    async loadRun(claim, parts) {
      const [run] = await database.$queryRaw<RunRow[]>(loadQuery(claim, parts));
      if (!run) return null;
      const { document, steps, split, ...values } = run;
      return {
        ...values,
        workflow: document === null ? null : publishedWorkflow.parse(document),
        steps: steps.map(withDates),
        split: split && {
          itemIndex: split.itemIndex,
          earlierSteps: split.earlierSteps.map(withDates),
        },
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
            alsoDo:
              isPause && "ask" in next.pause
                ? saveQuestion(next.pause.ask)
                : undefined,
          }),
        ),
      );
    },

    async finishRun(claim, save, end) {
      // Whoever stopped the run while it did its last step wants no more of it.
      const isCutOff = sql`(${end.split.length > 0} AND r.stop_requested)`;
      const change = sql`
        status = CASE WHEN ${isCutOff} THEN 'stopped'
          ELSE ${end.status} END::run_status,
        finished_at = now(), claimed_by = NULL, claim_expires_at = NULL`;
      return firstAnswer(
        await database.$queryRaw<{ stopRequested: boolean }[]>(
          saveQuery(claim, { ...save, inFlight: null }, change, {
            isProgress: true,
            alsoDo: end.status === "failed" ? pauseAfterFailures : undefined,
            split: end.split,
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
 * A run that has begun goes before one that has not. The runs of a split go in the
 * order of its items.
 *
 * A question whose run is taken before anybody answered it has expired. Whoever
 * answers at the same moment waits for the run's lock, and finds it gone on.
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
        r.split_item, r.started_at IS NULL AS is_new,
        row_number() OVER (
          PARTITION BY r.workflow_id
          ORDER BY r.started_at IS NULL, r.wake_at, r.created_at,
            r.split_item, r.id
        ) AS place
      ${dueRuns}
    ),
    allowed AS (
      SELECT due.*,
        coalesce(b.runs, 0) + row_number() OVER (
          PARTITION BY due.workspace_id
          ORDER BY due.is_new, due.wake_at, due.created_at, due.split_item,
            due.id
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
    ),
    expired AS (
      UPDATE approvals a SET answer = 'expired', answered_at = now()
      FROM picked WHERE a.run_id = picked.id AND a.answer IS NULL
    ),
    taken AS (
      UPDATE runs SET
        status = 'running',
        claimed_by = ${request.workerId},
        claim_expires_at = now() + ${request.claimForMs} * interval '1 millisecond',
        attempts = attempts + 1,
        started_at = coalesce(started_at, now()),
        told_at = NULL,
        history_status = NULL
      FROM picked WHERE runs.id = picked.id
      RETURNING runs.id, runs.workspace_id, runs.workflow_id,
        runs.workflow_version_id, runs.attempts, runs.stop_requested
    )
    SELECT id AS "runId", workspace_id AS "workspaceId",
      workflow_id AS "workflowId", workflow_version_id AS "workflowVersionId",
      attempts, stop_requested AS "stopRequested"
    FROM taken`;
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

/** A date inside JSON arrives as text. */
type StepRow = Omit<SavedStep, "startedAt" | "finishedAt"> & {
  startedAt: string | null;
  finishedAt: string | null;
};

type RunRow = Omit<LoadedRun, "workflow" | "steps" | "split"> & {
  document: unknown;
  steps: StepRow[];
  split: { itemIndex: number; earlierSteps: StepRow[] } | null;
};

const asDate = (text: string | null) => (text === null ? null : new Date(text));
const withDates = (step: StepRow): SavedStep => ({
  ...step,
  startedAt: asDate(step.startedAt),
  finishedAt: asDate(step.finishedAt),
});

const stepAsJson = (output: Prisma.Sql) => sql`jsonb_build_object(
  'stepId', s.node_id, 'itemIndex', s.item_index, 'status', s.status,
  'output', ${output}, 'origins', s.item_origins,
  'branches', s.item_branches, 'attempts', s.attempts,
  'error', s.error, 'failedSettings', s.failed_settings,
  'startedAt', s.started_at, 'finishedAt', s.finished_at,
  'waitedFor', s.waited_for)`;

/** The steps whose outputs another step of the run `r` refers to. */
const usedSteps = sql`(
  SELECT jsonb_object_keys(v.document -> 'usedBy')
  FROM workflow_versions v WHERE v.id = r.workflow_version_id)`;

/**
 * An item's own output is read only if a step refers to it. There can be thousands
 * of 256 KB each, and Postgres refuses to answer with more than 256 MB. A whole
 * step has one row, and a split needs its output even if no step refers to it.
 */
const ownOutput = sql`CASE WHEN s.item_index = ${WHOLE_STEP}::int
  OR s.status = 'waiting' OR s.node_id IN ${usedSteps} THEN s.output END`;

/**
 * What the runs before a split had done, as steps. What started the first of them
 * has no row, so it is written like one. Only outputs that a step refers to are
 * read, because every run of the split reads all of this. The item of the split
 * itself is in the run already.
 */
const earlierSteps = (withOutputs: boolean) => sql`(
  WITH RECURSIVE before AS (
    SELECT p.id, p.parent_run_id FROM runs p
    WHERE p.id = r.parent_run_id AND p.workspace_id = r.workspace_id
    UNION ALL
    SELECT p.id, p.parent_run_id FROM before JOIN runs p
      ON p.id = before.parent_run_id AND p.workspace_id = r.workspace_id
  )
  SELECT jsonb_agg(step) FROM (
    SELECT ${stepAsJson(sql`CASE WHEN ${withOutputs}
      AND s.node_id <> r.start_node AND s.node_id IN ${usedSteps} THEN s.output END`)} AS step
    FROM before JOIN run_steps s
      ON s.run_id = before.id AND s.workspace_id = r.workspace_id
    UNION ALL
    SELECT jsonb_build_object('stepId', p.start_node, 'itemIndex', -1,
      'status', 'succeeded', 'attempts', 1,
      'output', CASE WHEN ${withOutputs} THEN
        jsonb_build_object('kind', 'full', 'items', p.trigger_data) END,
      'origins', (SELECT jsonb_agg('[]'::jsonb)
        FROM jsonb_array_elements(p.trigger_data)))
    FROM before JOIN runs p ON p.id = before.id
    WHERE before.parent_run_id IS NULL
  ) steps)`;

/** Everything a run needs, in one trip. */
function loadQuery(
  claim: RunClaim,
  {
    withWorkflow,
    withOutputs,
  }: { withWorkflow: boolean; withOutputs: boolean },
): Prisma.Sql {
  const ownStep = stepAsJson(withOutputs ? ownOutput : sql`NULL::jsonb`);
  return sql`
    SELECT
      CASE WHEN ${withWorkflow} THEN (
        SELECT v.document FROM workflow_versions v
        WHERE v.id = r.workflow_version_id AND v.workspace_id = r.workspace_id
      ) END AS document,
      r.trigger_data AS "triggerData", r.parent_run_id AS "parentRunId",
      r.start_node AS "startStepId", r.depth,
      r.active_ms AS "activeMs", r.in_flight AS "inFlight",
      (SELECT time_zone FROM workspaces WHERE id = r.workspace_id) AS "timeZone",
      coalesce((
        SELECT jsonb_agg(${ownStep}) FROM run_steps s
        WHERE s.run_id = r.id AND s.workspace_id = r.workspace_id
      ), '[]') AS steps,
      CASE WHEN r.parent_run_id IS NOT NULL THEN jsonb_build_object(
        'itemIndex', r.split_item, 'earlierSteps', ${earlierSteps(withOutputs)}) END AS split,
      (SELECT jsonb_build_object('stepId', a.node_id, 'answer', a.answer,
          'edits', a.edits)
        FROM approvals a
        WHERE a.run_id = r.id AND a.workspace_id = r.workspace_id
          AND a.answer IS NOT NULL
        ORDER BY a.created_at DESC LIMIT 1) AS approval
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
    split = [],
  }: {
    /** The worker is clearly not dying of this run, so stop counting. */
    isProgress: boolean;
    alsoDo?: Prisma.Sql;
    split?: RunEnd["split"];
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
    waited_for: step.waitedFor,
  }));
  const keys = save.remember.flatMap(({ stepId, keys }) =>
    keys.map((key) => ({ node_id: stepId, key: savedKey(key) })),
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
        r.depth, r.status, r.wake_at, r.stop_requested, r.parent_run_id
    )
    ${steps.length > 0 ? saveSteps(toPostgresJson(steps)) : Prisma.empty}
    ${keys.length > 0 ? saveKeys(toPostgresJson(keys)) : Prisma.empty}
    ${save.changes.length > 0 ? saveChanges(toPostgresJson(save.changes)) : Prisma.empty}
    ${split.length > 0 ? makeRuns(split) : Prisma.empty}
    ${save.costUsd > 0 || split.length > 0 ? saveUsage(save.costUsd, split) : Prisma.empty}
    ${alsoDo}
    SELECT mine.stop_requested AS "stopRequested",
      pg_notify(${RUN_CHANNEL}, mine.id::text)::text AS told,
      CASE WHEN ${split.length > 0}
          OR (mine.status = 'queued' AND mine.wake_at <= now())
        THEN pg_notify(${WORK_CHANNEL}, '')::text END AS woken
    FROM mine`;
}

/** Only a waiting row may change. A step that is done stays as it was saved. */
const saveSteps = (steps: string) => sql`, saved_steps AS (
  INSERT INTO run_steps (workspace_id, run_id, node_id, item_index, status,
    output, item_origins, item_branches, attempts, error, failed_settings,
    started_at, finished_at, waited_for)
  SELECT mine.workspace_id, mine.id, s.node_id, s.item_index,
    s.status::step_status, s.output, s.item_origins, s.item_branches,
    s.attempts, s.error, s.failed_settings, s.started_at, s.finished_at,
    s.waited_for
  FROM mine, jsonb_to_recordset(${steps}::jsonb) AS s(
    node_id text, item_index int, status text, output jsonb,
    item_origins jsonb, item_branches jsonb, attempts int, error jsonb,
    failed_settings jsonb, started_at timestamptz, finished_at timestamptz,
    waited_for text)
  ON CONFLICT (run_id, node_id, item_index) DO UPDATE SET
    status = excluded.status, output = excluded.output,
    item_origins = excluded.item_origins,
    item_branches = excluded.item_branches, attempts = excluded.attempts,
    error = excluded.error, failed_settings = excluded.failed_settings,
    started_at = excluded.started_at, finished_at = excluded.finished_at,
    waited_for = excluded.waited_for
  WHERE run_steps.status = 'waiting'
)`;

/**
 * A test run remembers nothing, or the live workflow would skip what was only
 * tried out. A key that a repeated run was let through with belongs to that run
 * from now on.
 */
const saveKeys = (keys: string) => sql`, saved_keys AS (
  INSERT INTO remembered_items (workspace_id, workflow_id, node_id, key, run_id)
  SELECT DISTINCT mine.workspace_id, mine.workflow_id, k.node_id, k.key, mine.id
  FROM mine JOIN workflow_versions v
    ON v.id = mine.workflow_version_id AND NOT v.is_private
  CROSS JOIN jsonb_to_recordset(${keys}::jsonb) AS k(node_id text, key text)
  ORDER BY k.node_id, k.key
  ON CONFLICT (workflow_id, node_id, key) DO UPDATE SET run_id = excluded.run_id
)`;

/** The run waits only if nobody has stopped it in the meantime. */
const saveQuestion = ({
  stepId,
  content,
  expiresAt,
}: Extract<RunPause, { ask: unknown }>["ask"]) => sql`, asked AS (
  INSERT INTO approvals (workspace_id, run_id, node_id, content, expires_at)
  SELECT mine.workspace_id, mine.id, ${stepId},
    ${toPostgresJson(content)}::jsonb, ${expiresAt}
  FROM mine WHERE mine.status = 'waiting'
)`;

const makeRuns = (split: RunEnd["split"]) => sql`, made AS (
  INSERT INTO runs (workspace_id, workflow_id, workflow_version_id, start_node,
    trigger_data, depth, duplicate_key, parent_run_id, split_item)
  SELECT mine.workspace_id, mine.workflow_id, mine.workflow_version_id,
    x."startStepId", x."triggerData", mine.depth, x."duplicateKey", mine.id,
    x."itemIndex"
  FROM mine, jsonb_to_recordset(${toPostgresJson(split)}::jsonb) AS x(
    "startStepId" text, "itemIndex" int, "triggerData" jsonb,
    "duplicateKey" text)
  WHERE mine.status <> 'stopped'
)`;

const saveChanges = (changes: string) => sql`, saved_changes AS (
  INSERT INTO own_changes
    (workspace_id, workflow_id, run_id, resource, place, value, depth)
  SELECT mine.workspace_id, mine.workflow_id, mine.id, c.resource, c.place,
    coalesce(c.value, 'null'), mine.depth
  FROM mine, jsonb_to_recordset(${changes}::jsonb)
    AS c(resource text, place text, value jsonb)
)`;

/**
 * A split counts as one run for each hundred items, and the runs it makes do not
 * count. Its own run has been counted as one when it started, unless that was made
 * by a split too. Those of a test run count as test runs. One part for the cost and
 * the runs, because a statement can change a row only once.
 */
function saveUsage(costUsd: number, split: RunEnd["split"]): Prisma.Sql {
  const sizes = Map.groupBy(split, ({ startStepId }) => startStepId).values();
  const counted = [...sizes].reduce(
    (all, { length }) => all + Math.ceil(length / limits.splitItemsPerRun),
    0,
  );
  const runs =
    counted === 0
      ? sql`0`
      : sql`CASE WHEN mine.status = 'stopped' THEN 0
          WHEN mine.parent_run_id IS NULL THEN ${counted - 1}::int
          ELSE ${counted}::int END`;
  return sql`, saved_usage AS (
    INSERT INTO usage (workspace_id, month, cost_usd, runs, test_runs)
    SELECT mine.workspace_id, ${thisMonth}, ${costUsd}::float8::numeric,
      CASE WHEN v.is_private THEN 0 ELSE ${runs} END,
      CASE WHEN v.is_private THEN ${runs} ELSE 0 END
    FROM mine JOIN workflow_versions v ON v.id = mine.workflow_version_id
    ON CONFLICT (workspace_id, month) DO UPDATE SET
      cost_usd = usage.cost_usd + excluded.cost_usd,
      runs = usage.runs + excluded.runs,
      test_runs = usage.test_runs + excluded.test_runs
  )`;
}

/**
 * Pauses a workflow when this failure and the ones since the last success add up.
 * Those from before a person resumed it no longer count.
 *
 * All runs of a split count as one, whatever came of how many, or one bad list
 * would pause the workflow. So a run that was split says nothing itself: whether
 * it went well is up to the runs made from it.
 */
const pauseAfterFailures = sql`, paused_workflow AS (
  UPDATE workflows w SET paused_at = now(), pause_reason = 'failures'
  FROM mine JOIN workflow_versions own ON own.id = mine.workflow_version_id
  WHERE w.id = mine.workflow_id AND w.paused_at IS NULL AND NOT own.is_private
    AND ${limits.failuresInARowBeforePause} <= (
      WITH RECURSIVE since AS (
        SELECT greatest(coalesce(w.resumed_at, '-infinity'), coalesce((
          SELECT r.finished_at FROM runs r
          JOIN workflow_versions v ON v.id = r.workflow_version_id
          WHERE r.workflow_id = mine.workflow_id AND NOT v.is_private
            AND r.status IN ('succeeded', 'done_with_errors')
            AND r.finished_at IS NOT NULL
            AND NOT EXISTS (SELECT 1 FROM runs part WHERE part.parent_run_id = r.id)
          ORDER BY r.finished_at DESC LIMIT 1), '-infinity')) AS time
      ),
      failed AS (
        SELECT mine.id, mine.parent_run_id
        UNION ALL
        SELECT r.id, r.parent_run_id FROM since, runs r
        JOIN workflow_versions v ON v.id = r.workflow_version_id
        WHERE r.workflow_id = mine.workflow_id AND r.id <> mine.id
          AND NOT v.is_private AND r.status = 'failed'
          AND r.finished_at > since.time
      ),
      -- From each run up to the first one of its split.
      up AS (
        SELECT coalesce(parent_run_id, id) AS id FROM failed
        UNION
        SELECT r.parent_run_id FROM up JOIN runs r ON r.id = up.id
        WHERE r.parent_run_id IS NOT NULL
      )
      SELECT count(*) FROM up JOIN runs r ON r.id = up.id
      WHERE r.parent_run_id IS NULL)
)`;

function pauseChange(pause: RunPause): Prisma.Sql {
  // A person may have asked it to stop during its last step. Nobody would look at
  // that again once the run has no worker.
  const change = sql`
    status = CASE WHEN r.stop_requested THEN 'stopped'
      ELSE ${pause.status} END::run_status,
    finished_at = CASE WHEN r.stop_requested THEN now() END,
    claimed_by = NULL, claim_expires_at = NULL`;
  if ("ask" in pause) return sql`${change}, wake_at = ${pause.ask.expiresAt}`;
  return "wakeAt" in pause ? sql`${change}, wake_at = ${pause.wakeAt}` : change;
}

const firstAnswer = ([answer]: { stopRequested: boolean }[]): SaveAnswer => ({
  held: answer !== undefined,
  stopRequested: answer?.stopRequested ?? false,
});
