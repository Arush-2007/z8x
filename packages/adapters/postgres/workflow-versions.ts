import { type PublishedWorkflow, publishedWorkflow } from "@z8x/core/contracts";
import type { NodeList } from "@z8x/core/node-format";
import { triggersOf } from "@z8x/core/triggers";
import type { Database } from "./client";
import { saveTriggers } from "./triggers";

export interface WorkflowVersion {
  id: string;
  workflowId: string;
  number: number;
  isPrivate: boolean;
  document: PublishedWorkflow;
}

/** The draft was saved again after the revision that is being published. */
export class OutdatedError extends Error {
  override name = "OutdatedError";
  constructor(readonly newestRevision: number) {
    super(`The draft is already at revision ${newestRevision}`);
  }
}

/**
 * Saves a version, which never changes afterwards. A private version is for
 * testing a draft. Any other becomes the one that triggers start, and saves the
 * triggers with it.
 *
 * Returns null if the workspace has no such workflow, or if it was closed. Throws a `PublishError`
 * when a trigger could never start, such as a schedule that cannot be read, and
 * an `OutdatedError` when the draft is no longer at `revision`.
 */
export async function saveWorkflowVersion(
  database: Database,
  version: {
    workspaceId: string;
    workflowId: string;
    /** Made by `prepareVersion`, which checks it. */
    document: PublishedWorkflow;
    isPrivate: boolean;
    nodes: NodeList;
    /** The revision of the draft that the document was made from. */
    revision?: number;
  },
): Promise<{ id: string; number: number } | null> {
  const { workspaceId, workflowId, document, isPrivate, nodes, revision } =
    version;
  return database.$transaction(async (tx) => {
    // The lock makes two people who publish together take different numbers. It
    // still lets a webhook add its run, which would otherwise wait for this
    // while this waits for the webhook's trigger. The one on the workspace keeps
    // its time zone from changing before the schedules are saved.
    const [found] = await tx.$queryRaw<
      { timeZone: string; now: Date; revision: number }[]
    >`
      SELECT s.time_zone AS "timeZone", now() AS now,
        w.draft_revision AS revision
      FROM workflows w JOIN workspaces s ON s.id = w.workspace_id
      WHERE w.id = ${workflowId}::uuid AND w.workspace_id = ${workspaceId}::uuid
        AND w.closed_at IS NULL
      FOR NO KEY UPDATE OF w FOR SHARE OF s`;
    if (!found) return null;
    // Nobody can save the draft while the lock is held, so an older revision
    // never goes live over a newer one.
    if (revision !== undefined && found.revision !== revision) {
      throw new OutdatedError(found.revision);
    }

    const last = await tx.workflowVersion.aggregate({
      where: { workflowId, workspaceId },
      _max: { number: true },
    });
    const saved = await tx.workflowVersion.create({
      data: {
        workspaceId,
        workflowId,
        number: (last._max.number ?? 0) + 1,
        document,
        isPrivate,
      },
      select: { id: true, number: true },
    });
    if (!isPrivate) {
      const triggers = triggersOf(document, nodes, found);
      await saveTriggers(tx, { workspaceId, workflowId }, triggers);
      // Last, because it locks the workflow against new runs.
      await tx.workflow.update({
        where: { id: workflowId, workspaceId },
        data: { activeVersionId: saved.id },
      });
    }
    return saved;
  });
}

/** Returns null if the workspace has no such version. */
export async function readWorkflowVersion(
  database: Database,
  { workspaceId, versionId }: { workspaceId: string; versionId: string },
): Promise<WorkflowVersion | null> {
  const version = await database.workflowVersion.findFirst({
    where: { id: versionId, workspaceId },
    select: {
      id: true,
      workflowId: true,
      number: true,
      isPrivate: true,
      document: true,
    },
  });
  return (
    version && {
      ...version,
      document: publishedWorkflow.parse(version.document),
    }
  );
}
