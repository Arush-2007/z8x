import { tmpdir } from "node:os";
import { join } from "node:path";
import type { Adapters } from "@z8x/core/contracts";
import { createHttpClient } from "./http";
import { keyVaultFor } from "./keys/vault";
import { localFileStore } from "./local";
import { connectDatabase, databaseUrl, triggerStore } from "./postgres";
import { postgresConnectionStore } from "./postgres/connections";
import { postgresRunStore } from "./postgres/runs";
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
  const url = databaseUrl(env);
  if (!url) throw new Error("DATABASE_URL is not set");
  const database = connectDatabase(url);
  const http = createHttpClient();
  const keys = keyVaultFor(env);

  return {
    adapters: {
      runs: postgresRunStore(database, url),
      triggers: triggerStore(database),
      connections: postgresConnectionStore(database, { keys, http, env }),
      keys,
      files: localFileStore(env.FILES_FOLDER ?? join(tmpdir(), "z8x")),
      http,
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
