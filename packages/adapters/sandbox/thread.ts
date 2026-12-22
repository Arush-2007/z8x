// Runs customer code in QuickJS, a JavaScript engine inside WebAssembly. It has
// no files, network, timers or modules, and cannot reach this program's memory.
// This file is started as a thread of its own, so it imports no other file here.
import { parentPort } from "node:worker_threads";
import variant from "@jitl/quickjs-singlefile-mjs-release-sync";
import type { CodeRequest } from "@z8x/core/contracts";
import {
  newQuickJSWASMModuleFromVariant,
  type QuickJSContext,
  shouldInterruptAfterDeadline,
} from "quickjs-emscripten-core";

/** `input` and `output` are JSON. */
export type ThreadRequest = Omit<CodeRequest, "input"> & { input: string };
export type ThreadAnswer =
  | { output: string; logs: string[] }
  /** What is wrong with the customer's code, in words for the customer. */
  | { problem: string };

const STACK_BYTES = 1024 * 1024;
const MOST_LOG_LINES = 100;
const MOST_LOG_LENGTH = 1_000;

/**
 * Prepared before the customer's code runs. `Function` reads that code as the
 * body of a function, so `return` works.
 */
const PROGRAM = `(function (code, input, writeLog) {
  "use strict";
  const { parse, stringify } = JSON;
  const asText = (value) =>
    typeof value === "string" ? value : stringify(value) ?? String(value);
  const log = (...values) => writeLog(values.map(asText).join(" "));
  globalThis.console = { log, info: log, warn: log, error: log, debug: log };
  const run = new Function("input", '"use strict";\\n' + code);
  return stringify(run(parse(input))) ?? "null";
})`;

const quickJs = await newQuickJSWASMModuleFromVariant(variant);

function run({
  code,
  input,
  timeoutMs,
  memoryMb,
}: ThreadRequest): ThreadAnswer {
  const runtime = quickJs.newRuntime();
  runtime.setMemoryLimit(memoryMb * 1024 * 1024);
  runtime.setMaxStackSize(STACK_BYTES);
  const deadline = Date.now() + timeoutMs;
  runtime.setInterruptHandler(shouldInterruptAfterDeadline(deadline));
  const vm = runtime.newContext();
  const logs: string[] = [];

  try {
    const program = vm.unwrapResult(vm.evalCode(PROGRAM));
    const args = [
      vm.newString(code),
      vm.newString(input),
      vm.newFunction("writeLog", (line) => {
        if (logs.length < MOST_LOG_LINES) {
          logs.push(vm.getString(line).slice(0, MOST_LOG_LENGTH));
        }
      }),
    ];
    const result = vm.callFunction(program, vm.undefined, ...args);
    for (const handle of [program, ...args]) handle.dispose();

    if (result.error) {
      const thrown: unknown = vm.dump(result.error);
      result.error.dispose();
      if (Date.now() >= deadline) {
        return {
          problem: `Your code ran longer than ${timeoutMs / 1000} s and was stopped. Look for a loop that never ends`,
        };
      }
      return { problem: describe(thrown, memoryMb) };
    }
    const output = vm.getString(result.value);
    result.value.dispose();
    return { output, logs };
  } finally {
    dispose(vm);
  }
}

function dispose(vm: QuickJSContext) {
  const { runtime } = vm;
  vm.dispose();
  runtime.dispose();
}

/** An error thrown in there arrives as its name and message. */
function describe(thrown: unknown, memoryMb: number): string {
  if (thrown === null || typeof thrown !== "object") {
    return `Your code stopped with: ${String(thrown)}`;
  }
  const { name, message } = thrown as { name?: unknown; message?: unknown };
  if (message === "out of memory") {
    return `Your code used more than ${memoryMb} MB of memory and was stopped`;
  }
  return `Your code stopped with: ${[name ?? "Error", message].filter(Boolean).join(": ")}`;
}

parentPort?.on("message", (request: ThreadRequest) => {
  parentPort?.postMessage(run(request));
});
