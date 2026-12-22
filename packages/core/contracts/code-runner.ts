import type { Json } from "./json";

export interface CodeRequest {
  /** The body of a function that receives `input` and returns a value. */
  code: string;
  input: Json;
  timeoutMs: number;
  memoryMb: number;
}

/** Runs code that customers write, away from secrets, files and the network. */
export interface CodeRunner {
  run(request: CodeRequest): Promise<{ output: Json; logs: string[] }>;
}
