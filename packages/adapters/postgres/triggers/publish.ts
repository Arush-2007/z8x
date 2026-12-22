import { PublishError } from "@z8x/core/references";
import type { PublishedTrigger } from "@z8x/core/triggers";
import type { Prisma } from "../generated/client";
import { jsonFor } from "./json";

/**
 * Makes the `triggers` rows of a workflow match the version being published. A
 * step that was there before keeps its row, and so its webhook address.
 */
export async function saveTriggers(
  tx: Prisma.TransactionClient,
  { workspaceId, workflowId }: { workspaceId: string; workflowId: string },
  triggers: PublishedTrigger[],
): Promise<void> {
  await refuseWrongConnections(tx, workspaceId, triggers);

  // Looks soon, so that a new trigger does not miss what changes from now on. A
  // look that is going on compares this time with its own start, so it must be
  // the time of this statement and not of the whole transaction.
  await tx.$executeRaw`
    INSERT INTO checks (workspace_id, connection_id, resource)
    SELECT DISTINCT ${workspaceId}::uuid, a."connectionId", a.resource
    FROM jsonb_to_recordset(${jsonFor(
      triggers.flatMap(({ watches }) => watches ?? []),
    )}::jsonb) AS a ("connectionId" uuid, resource text)
    ORDER BY 2, 3
    ON CONFLICT (connection_id, resource)
      DO UPDATE SET next_check_at = clock_timestamp()`;

  const steps = triggers.map(({ startNode }) => startNode);
  await tx.$executeRaw`
    DELETE FROM triggers
    WHERE workflow_id = ${workflowId}::uuid
      AND workspace_id = ${workspaceId}::uuid
      AND start_node <> ALL(${steps})`;

  // A schedule that is due but has not started yet keeps its time, or
  // publishing at that moment would lose it.
  await tx.$executeRaw`
    INSERT INTO triggers (workspace_id, workflow_id, start_node, type, version,
      settings, next_run_at, check_id)
    SELECT ${workspaceId}::uuid, ${workflowId}::uuid, a."startNode", a.type,
      a.version, a.settings, a."nextRunAt", c.id
    FROM jsonb_to_recordset(${jsonFor(triggers)}::jsonb) AS a (
      "startNode" text, type text, version int, settings jsonb,
      "nextRunAt" timestamptz, watches jsonb)
    LEFT JOIN checks c ON c.workspace_id = ${workspaceId}::uuid
      AND c.connection_id = (a.watches ->> 'connectionId')::uuid
      AND c.resource = a.watches ->> 'resource'
    ON CONFLICT (workflow_id, start_node) DO UPDATE SET
      type = excluded.type, version = excluded.version,
      settings = excluded.settings, check_id = excluded.check_id,
      next_run_at = CASE
        WHEN triggers.next_run_at <= now() AND triggers.type = excluded.type
          AND triggers.settings = excluded.settings
        THEN triggers.next_run_at ELSE excluded.next_run_at END,
      updated_at = now()`;
}

/** A connection of another workspace counts as missing. */
async function refuseWrongConnections(
  tx: Prisma.TransactionClient,
  workspaceId: string,
  triggers: PublishedTrigger[],
): Promise<void> {
  const watched = triggers.flatMap(({ watches }) => watches ?? []);
  if (watched.length === 0) return;
  const connections = await tx.$queryRaw<{ id: string; app: string }[]>`
    SELECT id::text, app FROM connections
    WHERE workspace_id = ${workspaceId}::uuid
      AND id::text = ANY(${watched.map(({ connectionId }) => connectionId)})`;
  const problems = watched
    .filter(
      ({ connectionId, app }) =>
        !connections.some((c) => c.id === connectionId && c.app === app),
    )
    .map(({ app }) => `A trigger needs a ${app} connection that exists.`);
  if (problems.length > 0) throw new PublishError([...new Set(problems)]);
}
