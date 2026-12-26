import { type TriggerSetup, triggerStore } from "@z8x/adapters/postgres";
import type { TriggerStore } from "@z8x/core/contracts";
import { webhookSetup } from "@z8x/core/triggers";
import { nodes } from "@z8x/nodes";
import { database, setting } from "./database";

let store: TriggerStore | undefined;

/**
 * The web app takes only this from the adapters, not all of them, because only
 * the worker opens connections and runs customer code.
 */
export function triggers(): TriggerStore {
  store ??= triggerStore(database());
  return store;
}

export function secretKey(): string {
  return setting("WEBHOOK_SECRET_KEY");
}

/** Null for a trigger that no webhook starts. */
export async function webhookOf({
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
