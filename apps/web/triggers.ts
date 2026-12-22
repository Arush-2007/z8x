import { triggerStore } from "@z8x/adapters/postgres";
import type { TriggerStore } from "@z8x/core/contracts";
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
