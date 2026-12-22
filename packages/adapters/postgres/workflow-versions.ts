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

/**
 * Saves a version, which never changes afterwards. A private version is for
 * testing a draft. Any other becomes the one that triggers start, and saves the
 * triggers with it.
 *
 * Returns null if the workspace has no such workflow. Throws a `PublishError`
 * when a trigger could never start, such as a schedule that cannot be read.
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
  },
): Promise<{ id: string; number: number } | null> {
  const { workspaceId, workflowId, document, isPrivate, nodes } = version;
  return database.$transaction(async (tx) => {
    // The lock makes two people who publish together take different numbers. It
    // still lets a webhook add its run, which would otherwise wait for this
    // while this waits for the webhook's trigger.
    const [found] = await tx.$queryRaw<{ timeZone: string; now: Date }[]>`
      SELECT s.time_zone AS "timeZone", now() AS now
      FROM workflows w JOIN workspaces s ON s.id = w.workspace_id
      WHERE w.id = ${workflowId}::uuid AND w.workspace_id = ${workspaceId}::uuid
      FOR NO KEY UPDATE OF w`;
    if (!found) return null;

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
