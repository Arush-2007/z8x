import type { Database } from "./client";
import type { WorkflowScope } from "./drafts";
import { Prisma } from "./generated/client";
import { discardKeptEvents } from "./kept-events";
import { idOf, isOpen, stopAll } from "./runs-by-hand";
import { isDeadlock } from "./workflows";

const { sql } = Prisma;

/**
 * Closes a workflow for good. Its triggers are deleted, its runs that have not
 * ended are stopped, also test runs, and events that were kept are discarded. What
 * its dashboard shows stays. Returns false if the workspace has no such workflow, or
 * if it was closed before.
 */
export async function closeWorkflow(
  database: Database,
  scope: WorkflowScope,
): Promise<boolean> {
  const { workspaceId, workflowId } = scope;
  const isTheirs = sql`(workflow_id = ${idOf(workflowId)}::uuid
    AND workspace_id = ${workspaceId}::uuid)`;
  const endRuns = async (from: Pick<Database, "$queryRaw">) => {
    await stopAll(
      from,
      sql`SELECT r.id FROM runs r WHERE ${isTheirs} AND ${isOpen}`,
    );
    await discardKeptEvents(from, scope);
  };
  // In the order in which deleting a workflow locks them.
  const close = () =>
    database.$transaction(
      async (tx) => {
        await tx.$executeRaw`DELETE FROM triggers WHERE ${isTheirs}`;
        await endRuns(tx);
        return tx.$executeRaw`
          UPDATE workflows SET closed_at = now(), updated_at = now()
          WHERE id = ${idOf(workflowId)}::uuid
            AND workspace_id = ${workspaceId}::uuid AND closed_at IS NULL`;
      },
      { timeout: 30_000 },
    );
  const closed = await close().catch((error) => {
    // Publishing locks them the other way round.
    if (isDeadlock(error)) return close();
    throw error;
  });
  // A run that a person started meanwhile. From here on nobody can.
  if (closed > 0) await endRuns(database);
  return closed > 0;
}
