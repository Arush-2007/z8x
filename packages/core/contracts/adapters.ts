import type { CodeRunner } from "./code-runner";
import type { FileStore } from "./file-store";
import type { HttpClient } from "./http-client";
import type { KeyVault } from "./key-vault";
import type { Memory } from "./memory";
import type { RunStore } from "./run-store";

/** Every outside tool, supplied once at start-up so tests can replace any of them. */
export interface Adapters {
  runs: RunStore;
  keys: KeyVault;
  files: FileStore;
  http: HttpClient;
  code: CodeRunner;
  memory: Memory;
}
