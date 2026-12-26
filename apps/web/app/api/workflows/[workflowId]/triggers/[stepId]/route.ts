import { readTriggerSetup, replaceWebhookToken } from "@z8x/adapters/postgres";
import { requireWorkspace } from "../../../../../../auth/workspace";
import { database } from "../../../../../../database";
import type { PublishedTrigger } from "../../../../../../editor/panel/requests";
import { webhookOf } from "../../../../../../triggers";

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
