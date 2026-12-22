import { createHash } from "node:crypto";
import { type PublishedWorkflow, publishedWorkflow } from "@z8x/core/contracts";
import { checkMove, type MoveAnswer, type StepTrace } from "@z8x/core/engine";
import { WORK_CHANNEL } from "./channels";
import type { Database } from "./client";
import type { WorkflowScope } from "./drafts";
import { Prisma } from "./generated/client";
import { RUN_CHANNEL } from "./runs/channel";
import { idOf, isOpen, stopNow } from "./runs-by-hand";
import { hasWorker } from "./stopped";

const { sql } = Prisma;

export interface PauseState {
  pausedAt: Date | null;
  /** Such as `failures`, `unpaid` or `person`. */
  pauseReason: string | null;
}

/** The runs of a workflow that have not ended. Test runs are never held. */
const isOfWorkflow = ({ workspaceId, workflowId }: WorkflowScope) => sql`(
  r.workflow_id = ${idOf(workflowId)}::uuid
  AND r.workspace_id = ${workspaceId}::uuid AND ${isOpen}
  AND NOT (SELECT v.is_private FROM workflow_versions v
    WHERE v.id = r.workflow_version_id))`;

const isWorkflow = ({ workspaceId, workflowId }: WorkflowScope) => sql`(
  w.id = ${idOf(workflowId)}::uuid AND w.workspace_id = ${workspaceId}::uuid)`;

/**
 * Pauses a workflow, which holds every run that no worker has. One that was
 * already paused for another reason, such as ten failures in a row, keeps that
 * reason. Null if the workspace has no such workflow.
 */
export async function pauseWorkflow(
  database: Database,
  scope: WorkflowScope,
): Promise<PauseState | null> {
  const [answer] = await database.$queryRaw<PauseState[]>`
    UPDATE workflows w SET paused_at = coalesce(w.paused_at, now()),
      pause_reason = CASE WHEN w.paused_at IS NULL
        THEN 'person' ELSE w.pause_reason END
    WHERE ${isWorkflow(scope)}
    RETURNING w.paused_at AS "pausedAt", w.pause_reason AS "pauseReason"`;
  return answer ?? null;
}

/**
 * Stops every run of a workflow that has not ended, as `stopRun` does for one.
 * Returns how many ended at once, and how many a worker stops after the step it
 * is working on.
 */
export async function cancelRuns(
  database: Database,
  scope: WorkflowScope,
): Promise<{ stopped: number; stopping: number }> {
  const [answer] = await database.$queryRaw<
    { stopped: number; stopping: number }[]
  >`
    WITH open AS (
      SELECT r.id FROM runs r WHERE ${isOfWorkflow(scope)}
      ORDER BY r.id FOR UPDATE
    ),
    asked AS (
      UPDATE runs r SET ${stopNow} FROM open
      WHERE r.id = open.id AND ${isOpen}
      RETURNING r.id, r.status
    ),
    told AS (SELECT pg_notify(${RUN_CHANNEL}, id::text) FROM asked)
    SELECT count(*) FILTER (WHERE status = 'stopped')::int AS stopped,
      count(*) FILTER (WHERE status = 'running')::int AS stopping,
      (SELECT count(*)::int FROM told) AS told
    FROM asked`;
  return { stopped: answer?.stopped ?? 0, stopping: answer?.stopping ?? 0 };
}

// ----------------------------------------------------------------- Resuming

/** Held runs that would all go on in the same way. */
export type HeldRuns = { runs: number } & MoveAnswer;

/** What a person decides about when they resume a workflow. */
export interface ResumePlan {
  /** Give it back when resuming. It changes when anything below does. */
  seen: string;
  /** The number of the live version. */
  version: number;
  /** Runs that no worker has. Those that wait for a person are among them. */
  held: number;
  /** Held runs whose time has come, so they go on at once. */
  overdue: number;
  /** Held runs that need an answer from a person before they go on. */
  needAnswer: number;
  /** Held runs that began with another version than the live one. */
  older: number;
  groups: HeldRuns[];
  /**
   * Runs of an older version that a worker is busy with. They cannot be moved
   * before they are done or have to wait, and would keep their version if the
   * workflow went on now.
   */
  busy: number;
}

export interface ResumeChoice {
  /** From the plan that the person saw. */
  seen: string;
  /** What happens to the runs that can go on with the live version. */
  able: "continue" | "cancel";
  /** What happens to the others. They could finish only with their own version. */
  unable: "finish" | "cancel";
  /** What happens if some are busy: nothing yet, or they keep their version. */
  busy: "wait" | "keep";
}

export type ResumeAnswer =
  | { result: "resumed"; continued: number; cancelled: number }
  /** The plan is another one now, or some are still busy. Nothing was done. */
  | { result: "changed"; plan: ResumePlan }
  /** Somebody else has resumed it. */
  | { result: "not-paused" };

/** Null if the workspace has no such workflow that is paused. */
export async function planResume(
  database: Database,
  scope: WorkflowScope,
): Promise<ResumePlan | null> {
  return (await readPlan(database, scope))?.plan ?? null;
}

/**
 * Lets a paused workflow go on, and moves its held runs to the live version or
 * cancels them. All of it happens, or nothing. It does nothing either if the
 * runs or the live version are no longer what the person saw, or if a run is busy
 * with an older version and the person did not accept that. Null if the workspace
 * has no such workflow.
 */
export async function resumeWorkflow(
  database: Database,
  scope: WorkflowScope,
  choice: ResumeChoice,
): Promise<ResumeAnswer | null> {
  return database.$transaction(
    async (tx) => {
      // First the runs and then the workflow, in the order of a worker that saves
      // a failure. With both locked, no run moves on and nothing is published.
      await tx.$queryRaw`
        SELECT count(*)::int FROM (
          SELECT r.id FROM runs r WHERE ${isOfWorkflow(scope)}
          ORDER BY r.id FOR UPDATE
        ) locked`;
      const [workflow] = await tx.$queryRaw<{ isPaused: boolean }[]>`
        SELECT w.paused_at IS NOT NULL AS "isPaused" FROM workflows w
        WHERE ${isWorkflow(scope)} FOR NO KEY UPDATE`;
      if (!workflow) return null;
      if (!workflow.isPaused) return { result: "not-paused" };
      const read = await readPlan(tx, scope);
      if (!read) return { result: "not-paused" };
      const { plan, groups } = read;
      if (
        plan.seen !== choice.seen ||
        (plan.busy > 0 && choice.busy !== "keep")
      ) {
        return { result: "changed", plan };
      }

      const idsOf = (isWanted: (group: Group) => boolean) =>
        groups.filter(isWanted).flatMap(({ ids }) => ids);
      const cancelled = idsOf(({ answer }) =>
        answer.canMove ? choice.able === "cancel" : choice.unable === "cancel",
      );
      const moved = idsOf(
        ({ answer }) => answer.canMove && choice.able === "continue",
      );
      const finished = idsOf(
        ({ answer }) => !answer.canMove && choice.unable === "finish",
      );
      await tx.$queryRaw`
        WITH stopped AS (
          UPDATE runs r SET ${stopNow}
          WHERE r.id = ANY(${cancelled}::uuid[]) RETURNING r.id
        ),
        continued AS (
          UPDATE runs r SET
            workflow_version_id = CASE WHEN c.is_moved
              THEN w.active_version_id ELSE r.workflow_version_id END,
            first_version = CASE
              WHEN c.is_moved AND r.started_at IS NOT NULL
                AND r.workflow_version_id <> w.active_version_id
              THEN coalesce(r.first_version, v.number)
              ELSE r.first_version END,
            -- A worker that only froze must not take its run back, because it
            -- would go on with the version that it has read.
            claimed_by = NULL, claim_expires_at = NULL
          FROM (
            SELECT id, true AS is_moved FROM unnest(${moved}::uuid[]) AS id
            UNION ALL SELECT id, false FROM unnest(${finished}::uuid[]) AS id
          ) c, workflows w, workflow_versions v
          WHERE r.id = c.id AND w.id = r.workflow_id
            AND v.id = r.workflow_version_id
          RETURNING r.id
        ),
        resumed AS (
          UPDATE workflows w SET paused_at = NULL, pause_reason = NULL,
            resumed_at = now()
          WHERE ${isWorkflow(scope)} RETURNING w.id
        ),
        woken AS (SELECT pg_notify(${WORK_CHANNEL}, '') FROM resumed),
        told AS (SELECT pg_notify(${RUN_CHANNEL}, id::text)
          FROM (SELECT id FROM stopped UNION ALL SELECT id FROM continued) changed)
        SELECT (SELECT count(*)::int FROM woken) AS woken,
          (SELECT count(*)::int FROM told) AS told`;
      return {
        result: "resumed",
        continued: plan.held - cancelled.length,
        cancelled: cancelled.length,
      };
    },
    { timeout: 30_000 },
  );
}

/** Held runs of one version that are equally far. */
interface Group {
  ids: string[];
  answer: MoveAnswer;
}

interface GroupRow {
  versionId: string;
  startStepId: string;
  /** What a worker was sending when it died. */
  sending: string | null;
  steps: StepTrace[];
  ids: string[];
  overdue: number;
  needAnswer: number;
}

/**
 * Checks every held run against the live version. Runs that are equally far get
 * the same answer, so they are put together in the database, and a workflow with
 * thousands of held runs needs only a few checks.
 */
async function readPlan(
  database: Pick<Database, "$queryRaw">,
  scope: WorkflowScope,
): Promise<{ plan: ResumePlan; groups: Group[] } | null> {
  const [workflow] = await database.$queryRaw<
    { liveId: string; busy: number }[]
  >`
    SELECT w.active_version_id::text AS "liveId", (
        SELECT count(*)::int FROM runs r
        WHERE ${isOfWorkflow(scope)} AND ${hasWorker}
          AND r.workflow_version_id <> w.active_version_id
      ) AS busy
    FROM workflows w WHERE ${isWorkflow(scope)}
      AND w.paused_at IS NOT NULL AND w.active_version_id IS NOT NULL`;
  if (!workflow) return null;
  const { liveId, busy } = workflow;

  const rows = await database.$queryRaw<GroupRow[]>`
    SELECT "versionId", "startStepId", sending, steps,
      array_agg(id::text ORDER BY id) AS ids,
      count(*) FILTER (WHERE is_overdue)::int AS overdue,
      count(*) FILTER (WHERE status = 'paused')::int AS "needAnswer"
    FROM (
      SELECT r.id, r.status, r.workflow_version_id::text AS "versionId",
        r.start_node AS "startStepId", r.in_flight ->> 'stepId' AS sending,
        r.status = 'running'
          OR (r.status <> 'paused' AND r.wake_at <= now()) AS is_overdue,
        coalesce((
          SELECT jsonb_agg(${stepTrace} ORDER BY step.node_id) FROM (
            SELECT f.node_id,
              max(f.status::text) FILTER (WHERE f.item_index = -1) AS status,
              -- Each item that was sent has its own row, which holds all of it.
              coalesce(bool_or(f.item_index >= 0 AND f.status = 'succeeded'),
                false) OR coalesce(bool_and(
                  f.output ->> 'kind' IS DISTINCT FROM 'sample'
                  OR jsonb_array_length(f.output -> 'items')
                    = (f.output -> 'count')::int
                ) FILTER (WHERE f.item_index = -1), true) AS is_whole
            FROM run_steps f
            WHERE f.run_id = r.id AND f.workspace_id = r.workspace_id
            GROUP BY f.node_id
          ) step), '[]') AS steps
      FROM runs r WHERE ${isOfWorkflow(scope)} AND NOT ${hasWorker}
    ) held
    GROUP BY "versionId", "startStepId", sending, steps
    ORDER BY min(id::text)`;

  const documents = await readDocuments(database, [
    liveId,
    ...rows.map(({ versionId }) => versionId),
  ]);
  const documentOf = (versionId: string) => {
    const found = documents.get(versionId);
    if (!found) throw new Error("A version of the workflow is missing");
    return found;
  };
  const live = documentOf(liveId);
  const groups = rows.map(
    ({ versionId, startStepId, sending, steps, ids }): Group => ({
      ids,
      answer: checkMove(
        { startStepId, steps: withSending(steps, sending) },
        documentOf(versionId).document,
        live.document,
      ),
    }),
  );
  const sum = (of: (row: GroupRow) => number) =>
    rows.reduce((all, row) => all + of(row), 0);
  const seen = createHash("sha256")
    .update(
      JSON.stringify([
        liveId,
        rows.map(({ versionId, sending, steps, ids }) => [
          versionId,
          sending,
          steps,
          ids,
        ]),
      ]),
    )
    .digest("hex");
  return {
    groups,
    plan: {
      seen,
      version: live.number,
      held: sum(({ ids }) => ids.length),
      overdue: sum(({ overdue }) => overdue),
      needAnswer: sum(({ needAnswer }) => needAnswer),
      older: sum(({ versionId, ids }) =>
        versionId === liveId ? 0 : ids.length,
      ),
      groups: withSameAnswer(groups),
      busy,
    },
  };
}

const stepTrace = sql`jsonb_build_object('stepId', step.node_id,
  'state', CASE WHEN step.status IS NULL OR step.status = 'waiting' THEN 'begun'
    WHEN step.status = 'skipped' THEN 'skipped' ELSE 'done' END,
  'isWhole', step.is_whole)`;

/** Nothing else may say that a step has begun when its worker died. */
const withSending = (steps: StepTrace[], stepId: string | null) =>
  stepId === null || steps.some((step) => step.stepId === stepId)
    ? steps
    : [...steps, { stepId, state: "begun" as const, isWhole: true }];

async function readDocuments(
  database: Pick<Database, "$queryRaw">,
  versionIds: string[],
): Promise<Map<string, { number: number; document: PublishedWorkflow }>> {
  const versions = await database.$queryRaw<
    { id: string; number: number; document: unknown }[]
  >`
    SELECT id::text, number, document FROM workflow_versions
    WHERE id = ANY(${[...new Set(versionIds)]}::uuid[])`;
  return new Map(
    versions.map(({ id, number, document }) => [
      id,
      { number, document: publishedWorkflow.parse(document) },
    ]),
  );
}

/** The groups as a person sees them. How a run came there does not matter. */
function withSameAnswer(groups: Group[]): HeldRuns[] {
  const answers = new Map<string, HeldRuns>();
  for (const { ids, answer } of groups) {
    const key = JSON.stringify(answer);
    const runs = (answers.get(key)?.runs ?? 0) + ids.length;
    answers.set(key, { runs, ...answer });
  }
  return [...answers.values()];
}
