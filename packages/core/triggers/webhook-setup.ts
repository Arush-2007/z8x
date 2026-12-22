import type { AnyNode } from "../node-format/define-node";
import { webhookSecret } from "./webhook-secret";

export interface WebhookAddresses {
  /** `WEBHOOK_DIRECT_URL`, such as `https://hooks.example.com`. */
  direct: string;
  /** `WEBHOOK_INBOX_URL`, such as `https://inbox.example.com`. */
  inbox: string;
}

/**
 * What to show a customer who sets up a webhook: its address, and the text that
 * its node prepares, such as a script to paste. Only for the workflow's own
 * people, because the text may hold the secret.
 *
 * A sender that tries again after a failure gets the direct address. The others
 * get the inbox one, which will later move to a service that is always up. Until
 * then both lead to the same route.
 */
export async function webhookSetup(
  node: AnyNode,
  webhookToken: string,
  { addresses, secretKey }: { addresses: WebhookAddresses; secretKey: string },
): Promise<{ address: string; text: string | null }> {
  const { start } = node;
  if (start?.kind !== "webhook") {
    throw new Error(`“${node.name}” is not started by a webhook`);
  }
  const base = start.senderTriesAgain ? addresses.direct : addresses.inbox;
  const address = new URL(`/webhooks/${webhookToken}`, base).href;
  const secret = await webhookSecret(secretKey, webhookToken);
  return { address, text: start.setupText?.({ address, secret }) ?? null };
}
