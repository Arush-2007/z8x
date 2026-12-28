import { tmpdir } from "node:os";
import { join } from "node:path";
import type { Adapters, EmailSender, FileStore } from "@z8x/core/contracts";
import { s3FileStore, s3Settings } from "./aws";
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
import { postgresHistoryStore } from "./postgres/history";
import { postgresMemory } from "./postgres/memory";
import { postgresRunStore } from "./postgres/runs";
import { postgresSpreadsheetStore } from "./postgres/spreadsheets";
import { postgresTableStore } from "./postgres/tables";
import { areEmailsShown, resendEmailSender, resendSettings } from "./resend";
import { createCodeRunner } from "./sandbox";
import { isOnThisComputer } from "./this-computer";

/** Small databases allow about 20 connections, and the web app needs some too. */
const CONNECTIONS = 8;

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
  const files = chooseFileStore(env);
  const database = connectDatabase(url, CONNECTIONS);
  const http = createHttpClient();
  const keys = keyVaultFor(env);

  return {
    adapters: {
      runs: postgresRunStore(database, url),
      triggers: triggerStore(database),
      connections: postgresConnectionStore(database, { keys, http, env }),
      keys,
      files,
      http,
      code: createCodeRunner(),
      memory: postgresMemory(database),
      history: postgresHistoryStore(database),
      spreadsheets: postgresSpreadsheetStore(database),
      tables: postgresTableStore(database),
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

/** Also for the owner's commands, which use no other adapter besides the database. */
export function chooseFileStore(
  env: Record<string, string | undefined>,
): FileStore {
  const settings = s3Settings(env);
  if (settings) return s3FileStore(settings);
  if (env.FILES_FOLDER) return localFileStore(env.FILES_FOLDER);
  // A restart may empty this folder, and runs that wait would lose their data.
  if (isOnThisComputer(env)) return localFileStore(join(tmpdir(), "z8x"));
  throw new Error(
    "FILES_BUCKET is not set. Large results are kept in a temporary folder only while BETTER_AUTH_URL is on localhost",
  );
}
