import { type PublishedWorkflow, publishedWorkflow } from "@z8x/core/contracts";
import type { Database } from "./client";

export interface WorkflowVersion {
  id: string;
  workflowId: string;
  number: number;
  isPrivate: boolean;
  document: PublishedWorkflow;
}

/**
 * Saves a version, which never changes afterwards. A private version is for
 * testing a draft. Any other becomes the one that triggers start.
 *
 * Returns null if the workspace has no such workflow.
 */
export async function saveWorkflowVersion(
  database: Database,
  version: {
    workspaceId: string;
    workflowId: string;
    /** Made by `prepareVersion`, which checks it. */
    document: PublishedWorkflow;
    isPrivate: boolean;
  },
): Promise<{ id: string; number: number } | null> {
  const { workspaceId, workflowId, document, isPrivate } = version;
  return database.$transaction(async (tx) => {
    // The lock makes two people who publish together take different numbers.
    const found = await tx.$queryRaw<unknown[]>`
      SELECT 1 FROM workflows
      WHERE id = ${workflowId}::uuid AND workspace_id = ${workspaceId}::uuid
      FOR UPDATE`;
    if (found.length === 0) return null;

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
