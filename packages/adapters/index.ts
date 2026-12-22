import type { Adapters } from "@z8x/core/contracts";
import { createHttpClient } from "./http";
import { connectDatabase } from "./postgres";
import { createCodeRunner } from "./sandbox";

export interface ConnectedAdapters {
  adapters: Adapters;
  /** Call this last, when nothing uses the adapters any more. */
  close(): Promise<void>;
}

/**
 * Builds the adapters for a running program. This is the one place that decides
 * which version of each contract is used, so a new adapter changes one line here
 * and nothing in `apps`.
 */
export function connectAdapters(
  env: Record<string, string | undefined>,
): ConnectedAdapters {
  const url = env.DATABASE_URL;
  if (!url) throw new Error("DATABASE_URL is not set");
  const database = connectDatabase(url);

  return {
    adapters: {
      runs: notBuilt("RunStore"),
      triggers: notBuilt("TriggerStore"),
      connections: notBuilt("ConnectionStore"),
      keys: notBuilt("KeyVault"),
      files: notBuilt("FileStore"),
      http: createHttpClient(),
      code: createCodeRunner(),
      memory: notBuilt("Memory"),
    },
    close: () => database.$disconnect(),
  };
}

/** Stands in for an adapter that does not exist yet. Using it says so. */
function notBuilt<Contract extends object>(name: string): Contract {
  return new Proxy({} as Contract, {
    get(_target, method) {
      throw new Error(`${name}.${String(method)} is not built yet`);
    },
  });
}
