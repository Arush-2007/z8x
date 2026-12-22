import { connectDatabase, triggerStore } from "@z8x/adapters/postgres";
import type { TriggerStore } from "@z8x/core/contracts";

let store: TriggerStore | undefined;

/**
 * The web app takes only this from the adapters, not all of them, because only
 * the worker opens connections and runs customer code.
 */
export function triggers(): TriggerStore {
  store ??= triggerStore(connectDatabase(setting("DATABASE_URL")));
  return store;
}

export function secretKey(): string {
  return setting("WEBHOOK_SECRET_KEY");
}

function setting(name: string): string {
  const value = process.env[name];
  if (!value) throw new Error(`${name} is not set`);
  return value;
}
