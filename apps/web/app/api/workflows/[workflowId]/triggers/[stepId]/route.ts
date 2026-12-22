import {
  readTriggerSetup,
  replaceWebhookToken,
  type TriggerSetup,
} from "@z8x/adapters/postgres";
import { webhookSetup } from "@z8x/core/triggers";
import { nodes } from "@z8x/nodes";
import { requireWorkspace } from "../../../../../../auth/workspace";
import { database, setting } from "../../../../../../database";
import type { PublishedTrigger } from "../../../../../../editor/panel/requests";
import { secretKey } from "../../../../../../triggers";

type Context = RouteContext<"/api/workflows/[workflowId]/triggers/[stepId]">;

/** How a published trigger is set up, and why it may be silent. */
export async function GET(
  _request: Request,
  { params }: Context,
): Promise<Response> {
  const { workspace } = await requireWorkspace();
  const step = { workspaceId: workspace.id, ...(await params) };
  const found = await readTriggerSetup(database(), step);
  if (!found) return notFound("This workflow was not found.");
  const { trigger } = found;
  if (!trigger) return Response.json({ trigger: null });
  return Response.json({
    trigger: {
      webhook: await webhookOf(trigger),
      failures: trigger.failures,
      error: trigger.error?.message ?? null,
    } satisfies PublishedTrigger,
  });
}

/** Gives a webhook a new address. The old one stops working at once. */
export async function POST(
  _request: Request,
  { params }: Context,
): Promise<Response> {
  const { workspace } = await requireWorkspace();
  const step = { workspaceId: workspace.id, ...(await params) };
  const replaced = await replaceWebhookToken(database(), step);
  const webhook = replaced && (await webhookOf(replaced));
  return webhook
    ? Response.json({ webhook })
    : notFound("This trigger was not found. Publish the workflow again.");
}

const notFound = (problem: string) =>
  Response.json({ problem }, { status: 404 });

/** Null for a trigger that no webhook starts. */
async function webhookOf({
  type,
  version,
  webhookToken,
}: Pick<TriggerSetup, "type" | "version" | "webhookToken">) {
  const node = nodes.find(type, version);
  if (node?.start?.kind !== "webhook") return null;
  return webhookSetup(node, webhookToken, {
    addresses: {
      direct: setting("WEBHOOK_DIRECT_URL"),
      inbox: setting("WEBHOOK_INBOX_URL"),
    },
    secretKey: secretKey(),
  });
}
