import { tmpdir } from "node:os";
import { join } from "node:path";
import type { Adapters, EmailSender } from "@z8x/core/contracts";
import { createHttpClient } from "./http";
import { keyVaultFor } from "./keys/vault";
import { keepingEmailSender, localFileStore } from "./local";
import {
  connectDatabase,
  databaseUrl,
  emailStore,
  triggerStore,
} from "./postgres";
import { postgresConnectionStore } from "./postgres/connections";
import { postgresRunStore } from "./postgres/runs";
import { areEmailsShown, resendEmailSender, resendSettings } from "./resend";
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
  const emailSender = chooseEmailSender(env);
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
      emails: emailStore(database),
      emailSender,
    },
    close: () => database.$disconnect(),
  };
}

function chooseEmailSender(
  env: Record<string, string | undefined>,
): EmailSender {
  const settings = resendSettings(env);
  if (settings) return resendEmailSender(settings);
  if (areEmailsShown(env)) return keepingEmailSender(console.log);
  throw new Error(
    "RESEND_API_KEY and EMAIL_FROM are not set. Emails are shown here instead only while BETTER_AUTH_URL is on localhost",
  );
}

/** Stands in for an adapter that does not exist yet. Using it says so. */
function notBuilt<Contract extends object>(name: string): Contract {
  return new Proxy({} as Contract, {
    get(_target, method) {
      throw new Error(`${name}.${String(method)} is not built yet`);
    },
  });
}
