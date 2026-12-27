import type { CodeRunner } from "./code-runner";
import type { ConnectionStore } from "./connection-store";
import type { EmailSender } from "./email-sender";
import type { EmailStore } from "./email-store";
import type { FileStore } from "./file-store";
import type { HistoryStore } from "./history-store";
import type { HttpClient } from "./http-client";
import type { KeyVault } from "./key-vault";
import type { Memory } from "./memory";
import type { RunStore } from "./run-store";
import type { SpreadsheetStore } from "./spreadsheet-store";
import type { TableStore } from "./table-store";
import type { TriggerStore } from "./trigger-store";

/** Every outside tool, supplied once at start-up so tests can replace any of them. */
export interface Adapters {
  runs: RunStore;
  triggers: TriggerStore;
  connections: ConnectionStore;
  keys: KeyVault;
  files: FileStore;
  http: HttpClient;
  code: CodeRunner;
  memory: Memory;
  history: HistoryStore;
  spreadsheets: SpreadsheetStore;
  tables: TableStore;
  emails: EmailStore;
  emailSender: EmailSender;
}
