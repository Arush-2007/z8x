import {
  type PublishedWorkflow,
  type WorkflowDraft,
  workflowDraft,
} from "@z8x/core/contracts";
import type { NodeList } from "@z8x/core/node-format";
import {
  checkDraft,
  type DraftProblem,
  PublishError,
  prepareVersion,
  stopsPublishing,
} from "@z8x/core/references";
import { triggersOf } from "@z8x/core/triggers";
import { WORK_CHANNEL } from "./channels";
import type { Database } from "./client";
import { readAppsOfLogins } from "./connections/saved";
import { Prisma } from "./generated/client";
import { addRunByHand, idOf, type StartAnswer } from "./runs-by-hand";
import { jsonFor } from "./triggers/json";
import { OutdatedError, saveWorkflowVersion } from "./workflow-versions";

const { sql } = Prisma;

/** Every function here returns null when the workspace has no such workflow. */
export interface WorkflowScope {
  workspaceId: string;
  workflowId: string;
}

export interface SavedDraft {
  name: string;
  draft: WorkflowDraft;
  /** Give it back when saving or publishing. */
  revision: number;
  isPublished: boolean;
  hasChanges: boolean;
  pausedAt: Date | null;
  /** Such as `failures`, `unpaid` or `person`. */
  pauseReason: string | null;
}

/** Another tab saved first. Nothing was done, and `revision` is the newest one. */
export interface Outdated {
  result: "outdated";
  revision: number;
}

/** Nothing was done because of these problems. Warnings are not among them. */
export interface Refused {
  result: "refused";
  problems: DraftProblem[];
}

const isWorkflow = ({ workspaceId, workflowId }: WorkflowScope) => sql`(
  w.id = ${idOf(workflowId)}::uuid AND w.workspace_id = ${workspaceId}::uuid)`;

/**
 * Whether publishing would change anything. Moving steps on the canvas does not.
 * True while nothing is published.
 */
const hasChanges = sql`NOT EXISTS (
  SELECT 1 FROM workflow_versions v
  WHERE v.id = w.active_version_id AND v.workspace_id = w.workspace_id
    AND v.document - 'usedBy' - 'layout' = w.draft - 'layout')`;

export async function readDraft(
  database: Database,
  scope: WorkflowScope,
): Promise<SavedDraft | null> {
  const [found] = await database.$queryRaw<SavedDraft[]>`
    SELECT w.name, w.draft, w.draft_revision AS revision,
      w.active_version_id IS NOT NULL AS "isPublished",
      ${hasChanges} AS "hasChanges",
      w.paused_at AS "pausedAt", w.pause_reason AS "pauseReason"
    FROM workflows w WHERE ${isWorkflow(scope)}`;
  return found ? { ...found, draft: workflowDraft.parse(found.draft) } : null;
}

/**
 * Saves a draft over the revision that the editor had. If another tab saved in
 * between, it changes nothing.
 */
export async function saveDraft(
  database: Database,
  scope: WorkflowScope,
  { draft, revision }: { draft: WorkflowDraft; revision: number },
): Promise<
  { result: "saved"; revision: number; hasChanges: boolean } | Outdated | null
> {
  const json = jsonFor(draft);
  const [saved] = await database.$queryRaw<
    { revision: number; hasChanges: boolean }[]
  >`
    UPDATE workflows w SET draft = ${json}::jsonb,
      draft_revision = w.draft_revision + 1, updated_at = now()
    WHERE ${isWorkflow(scope)} AND w.draft_revision = ${revision}
    RETURNING w.draft_revision AS revision, ${hasChanges} AS "hasChanges"`;
  if (saved) return { result: "saved", ...saved };

  const [found] = await database.$queryRaw<
    { revision: number; hasChanges: boolean; isSame: boolean }[]
  >`
    SELECT w.draft_revision AS revision, ${hasChanges} AS "hasChanges",
      w.draft = ${json}::jsonb AS "isSame"
    FROM workflows w WHERE ${isWorkflow(scope)}`;
  if (!found) return null;
  const { isSame, ...newest } = found;
  // An earlier try did save it, but its answer never reached the editor.
  if (isSame) return { result: "saved", ...newest };
  return { result: "outdated", revision: newest.revision };
}

/** Publishes exactly the revision that the editor shows. */
export async function publishDraft(
  database: Database,
  scope: WorkflowScope,
  options: { revision: number; nodes: NodeList },
): Promise<
  { result: "published"; number: number } | Outdated | Refused | null
> {
  const ready = await prepareDraft(database, scope, options);
  if (!ready || "result" in ready) return ready;
  const { document } = ready;
  const { nodes, revision } = options;
  try {
    const saved = await saveWorkflowVersion(database, {
      ...scope,
      document,
      isPrivate: false,
      nodes,
      revision,
    });
    return saved && { result: "published", number: saved.number };
  } catch (error) {
    // Another tab saved while this one was being checked.
    if (error instanceof OutdatedError) {
      return { result: "outdated", revision: error.newestRevision };
    }
    if (!(error instanceof PublishError)) throw error;
    return {
      result: "refused",
      problems: triggerProblems(error, document, nodes),
    };
  }
}

/**
 * Runs the draft as it is, without publishing it: saves a private version and
 * starts it at a manual trigger. It also runs while the workflow is paused.
 */
export async function startTestRun(
  database: Database,
  scope: WorkflowScope,
  options: {
    revision: number;
    nodes: NodeList;
    /** Which manual trigger. The first one, if it is left out. */
    stepId?: string;
  },
): Promise<
  StartAnswer | { result: "no-manual-trigger" } | Outdated | Refused | null
> {
  const ready = await prepareDraft(database, scope, options);
  if (!ready || "result" in ready) return ready;
  const { document } = ready;
  const { nodes, stepId } = options;

  const trigger = document.steps.find(
    ({ id, type, version }) =>
      nodes.find(type, version)?.start?.kind === "manual" &&
      (stepId === undefined || id === stepId),
  );
  if (!trigger) return { result: "no-manual-trigger" };

  const version =
    (await lastTestedVersion(database, scope, document)) ??
    (await saveWorkflowVersion(database, {
      ...scope,
      document,
      isPrivate: true,
      nodes,
    }));
  if (!version) return null;
  return addRunByHand(database, {
    ...scope,
    versionId: version.id,
    startNode: trigger.id,
    triggerData: sql`'[{}]'::jsonb`,
  });
}

/**
 * Pauses a workflow, or lets it go on. One that was already paused for another
 * reason, such as ten failures in a row, keeps that reason.
 */
export async function setPaused(
  database: Database,
  scope: WorkflowScope,
  paused: boolean,
): Promise<Pick<SavedDraft, "pausedAt" | "pauseReason"> | null> {
  const change = paused
    ? sql`paused_at = coalesce(w.paused_at, now()), pause_reason =
        CASE WHEN w.paused_at IS NULL THEN 'person' ELSE w.pause_reason END`
    : sql`paused_at = NULL, pause_reason = NULL`;
  // Runs that were held can start now, so the worker is woken.
  const [answer] = await database.$queryRaw<
    Pick<SavedDraft, "pausedAt" | "pauseReason">[]
  >`
    UPDATE workflows w SET ${change} WHERE ${isWorkflow(scope)}
    RETURNING w.paused_at AS "pausedAt", w.pause_reason AS "pauseReason",
      pg_notify(${WORK_CHANNEL}, '')::text AS woken`;
  return answer
    ? { pausedAt: answer.pausedAt, pauseReason: answer.pauseReason }
    : null;
}

/** Reads the revision that the editor shows, and checks it. */
async function prepareDraft(
  database: Database,
  scope: WorkflowScope,
  { revision, nodes }: { revision: number; nodes: NodeList },
): Promise<{ document: PublishedWorkflow } | Outdated | Refused | null> {
  const saved = await readDraft(database, scope);
  if (!saved) return null;
  if (saved.revision !== revision) {
    return { result: "outdated", revision: saved.revision };
  }
  const logins = await readAppsOfLogins(database, {
    workspaceId: scope.workspaceId,
    steps: saved.draft.steps,
  });
  const { problems: found } = checkDraft(saved.draft, nodes, logins);
  const problems = found.filter(stopsPublishing);
  if (problems.length > 0) return { result: "refused", problems };
  return { document: prepareVersion(saved.draft, nodes) };
}

/** The last private version, if it does the same as this document. */
async function lastTestedVersion(
  database: Database,
  { workspaceId, workflowId }: WorkflowScope,
  document: PublishedWorkflow,
): Promise<{ id: string } | null> {
  const [found] = await database.$queryRaw<{ id: string }[]>`
    SELECT last.id FROM (
      SELECT id::text, document FROM workflow_versions
      WHERE workflow_id = ${workflowId}::uuid
        AND workspace_id = ${workspaceId}::uuid AND is_private
      ORDER BY number DESC LIMIT 1
    ) last
    WHERE last.document - 'layout' = ${jsonFor(document)}::jsonb - 'layout'`;
  return found ?? null;
}

/**
 * Some problems are found only while the triggers are saved, such as a schedule
 * that nobody can read. Checking each trigger alone tells which step has them.
 */
function triggerProblems(
  { problems }: PublishError,
  document: PublishedWorkflow,
  nodes: NodeList,
): DraftProblem[] {
  const stepOf = new Map<string, string>();
  for (const step of document.steps) {
    try {
      triggersOf({ ...document, steps: [step] }, nodes, {
        timeZone: "UTC",
        now: new Date(),
      });
    } catch (error) {
      if (!(error instanceof PublishError)) throw error;
      for (const problem of error.problems) stepOf.set(problem, step.id);
    }
  }
  return problems.map((message) => ({
    stepId: stepOf.get(message) ?? null,
    setting: null,
    kind: "setting",
    message,
  }));
}
