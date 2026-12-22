import type { SavedError } from "@z8x/core/contracts";
import type { Database } from "../client";
import { idOf } from "../runs-by-hand";

interface TriggerStep {
  workspaceId: string;
  workflowId: string;
  stepId: string;
}

/** What the settings panel shows about a trigger that is published. */
export interface TriggerSetup {
  type: string;
  version: number;
  webhookToken: string;
  /** How many looks at a watched resource failed in a row, and why. */
  failures: number;
  error: SavedError | null;
}

/**
 * Null if the workspace has no such workflow. `trigger` is null until the
 * workflow has been published with this step.
 */
export async function readTriggerSetup(
  database: Database,
  { workspaceId, workflowId, stepId }: TriggerStep,
): Promise<{ trigger: TriggerSetup | null } | null> {
  const [found] = await database.$queryRaw<
    (Omit<TriggerSetup, "type"> & { type: string | null })[]
  >`
    SELECT t.type, t.version, t.webhook_token AS "webhookToken",
      coalesce(c.failures, 0) AS failures, c.error
    FROM workflows w
    LEFT JOIN triggers t ON t.workflow_id = w.id
      AND t.workspace_id = w.workspace_id AND t.start_node = ${stepId}
    LEFT JOIN checks c ON c.id = t.check_id
      AND c.workspace_id = t.workspace_id
    WHERE w.id = ${idOf(workflowId)}::uuid
      AND w.workspace_id = ${workspaceId}::uuid`;
  if (!found) return null;
  const { type, ...trigger } = found;
  return { trigger: type === null ? null : { type, ...trigger } };
}

/**
 * Gives a webhook trigger a new address. The old one stops working at once. Null
 * if the workspace has no such trigger.
 */
export async function replaceWebhookToken(
  database: Database,
  { workspaceId, workflowId, stepId }: TriggerStep,
): Promise<Pick<TriggerSetup, "type" | "version" | "webhookToken"> | null> {
  const [replaced] = await database.$queryRaw<
    Pick<TriggerSetup, "type" | "version" | "webhookToken">[]
  >`
    UPDATE triggers SET webhook_token = gen_random_uuid()::text,
      updated_at = now()
    WHERE workflow_id = ${idOf(workflowId)}::uuid
      AND workspace_id = ${workspaceId}::uuid AND start_node = ${stepId}
    RETURNING type, version, webhook_token AS "webhookToken"`;
  return replaced ?? null;
}

/** Schedules are read in it, unless they name their own. */
export async function readTimeZone(
  database: Database,
  workspaceId: string,
): Promise<string> {
  const { timeZone } = await database.workspace.findUniqueOrThrow({
    where: { id: workspaceId },
    select: { timeZone: true },
  });
  return timeZone;
}
