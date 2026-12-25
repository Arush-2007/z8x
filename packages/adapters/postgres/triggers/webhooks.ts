import type { TriggerStore, WebhookTrigger } from "@z8x/core/contracts";
import { limits } from "@z8x/core/limits";
import type { Database } from "../client";
import { Prisma } from "../generated/client";
import { addRuns, isListening, wantedRun } from "./add-runs";
import { jsonFor } from "./json";

const thisMinute = Prisma.sql`date_trunc('minute', now())`;

export function webhookQueries(
  database: Database,
): Pick<TriggerStore, "findWebhook" | "startFromWebhook"> {
  return {
    async findWebhook(token) {
      // The token is the only thing a sender has. It names the workspace.
      const [trigger] = await database.$queryRaw<WebhookTrigger[]>`
        SELECT t.id, t.workspace_id AS "workspaceId",
          t.workflow_id AS "workflowId", t.type, t.version, t.settings,
          ${isListening} AS active
        FROM triggers t
        JOIN workflows w ON w.id = t.workflow_id
        JOIN workspaces s ON s.id = t.workspace_id
        WHERE t.webhook_token = ${token.replaceAll("\0", "")}`;
      return trigger ?? null;
    },

    async startFromWebhook({ id, workspaceId }, run) {
      const [answer] = await database.$queryRaw<
        {
          received: boolean;
          wanted: boolean;
          allowed: boolean;
          /** Only looked up if the run was not allowed. */
          known: boolean;
          added: string | null;
        }[]
      >`
        WITH received AS (
          UPDATE triggers SET
            webhook_count = CASE WHEN webhook_minute >= ${thisMinute}
              THEN webhook_count + 1 ELSE 1 END,
            webhook_minute = greatest(webhook_minute, ${thisMinute})
          WHERE id = ${id}::uuid AND workspace_id = ${workspaceId}::uuid
            AND (webhook_minute IS NULL OR webhook_minute < ${thisMinute}
              OR webhook_count < ${limits.webhooksPerMinutePerAddress})
          RETURNING id
        ),
        wanted AS (
          SELECT x.* FROM jsonb_to_record(${jsonFor(run)}::jsonb) AS x ${wantedRun}
          JOIN received ON received.id = x."triggerId"
        ),
        ${addRuns("keep")}
        SELECT EXISTS (SELECT 1 FROM received) AS received,
          EXISTS (SELECT 1 FROM candidates) AS wanted,
          EXISTS (SELECT 1 FROM allowed) AS allowed,
          NOT EXISTS (SELECT 1 FROM allowed) AND EXISTS (
            SELECT 1 FROM candidates c JOIN runs r
              ON r.workflow_id = c.workflow_id
              AND r.workspace_id = c.workspace_id
              AND r.duplicate_key = c."duplicateKey") AS known,
          (SELECT status::text FROM added) AS added,
          (SELECT count(*)::int FROM woken) AS woken`;
      if (!answer?.received) return "too-many";
      if (!answer.wanted) return "ignored";
      if (!answer.allowed) return answer.known ? "duplicate" : "full";
      if (!answer.added) return "duplicate";
      return answer.added === "kept" ? "kept" : "started";
    },
  };
}
