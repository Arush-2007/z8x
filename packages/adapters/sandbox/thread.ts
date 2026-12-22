// Runs customer code in QuickJS, a JavaScript engine inside WebAssembly. It has
// no files, network, timers or modules, and cannot reach this program's memory.
// This file is started as a thread of its own, so it imports no other file here.
import { parentPort, workerData } from "node:worker_threads";
import variant from "@jitl/quickjs-singlefile-mjs-release-sync";
import type { CodeRequest } from "@z8x/core/contracts";
import {
  newQuickJSWASMModuleFromVariant,
  newVariant,
  type QuickJSContext,
  type QuickJSHandle,
  shouldInterruptAfterDeadline,
} from "quickjs-emscripten-core";

/** For the whole life of a thread. */
export interface ThreadSettings {
  /** What the code may use, with room for QuickJS itself and the input. */
  mostMemoryMb: number;
}

/** `input` and `output` are JSON. */
export type ThreadRequest = Omit<CodeRequest, "input"> & {
  input: string;
  mostOutputMb: number;
};
export type ThreadAnswer =
  | { output: string; logs: string[] }
  /** What is wrong with the customer's code, in words for the customer. */
  | { problem: string };

const PAGES_PER_MB = 16;
const STACK_BYTES = 1024 * 1024;
const MOST_LOG_LINES = 100;
const MOST_TEXT_LENGTH = 1_000;

/**
 * Prepared before the customer's code runs. `Function` reads that code as the
 * body of a function, so `return` works.
 *
 * The memory limit counts only in here, so logs and errors are cut before they
 * are copied out. The code can replace built-in functions, so this keeps its own.
 */
const PROGRAM = `(function (code, input, writeLog) {
  "use strict";
  const { parse, stringify } = JSON;
  const { apply } = Reflect;
  const { slice } = String.prototype;
  const text = String;
  const cut = (value) => apply(slice, text(value), [0, ${MOST_TEXT_LENGTH}]);

  let lines = 0;
  const asText = (value) =>
    typeof value === "string" ? value : stringify(value) ?? text(value);
  const log = (...values) => {
    if (lines++ < ${MOST_LOG_LINES}) writeLog(cut(values.map(asText).join(" ")));
  };
  globalThis.console = { log, info: log, warn: log, error: log, debug: log };

  const describe = (thrown) => {
    if (thrown === null || typeof thrown !== "object") return cut(thrown);
    const { name, message } = thrown;
    return cut(name ?? "Error") + (message ? ": " + cut(message) : "");
  };
  try {
    const run = new Function("input", '"use strict";\\n' + code);
    const output = stringify(run(parse(input))) ?? "null";
    return { output, problem: null };
  } catch (thrown) {
    return { output: null, problem: describe(thrown) };
  }
})`;

/** Node has this constructor, but its types leave it out. */
const { Memory } = (
  globalThis as unknown as {
    WebAssembly: {
      Memory: new (size: {
        initial: number;
        maximum: number;
      }) => { grow(pages: number): number };
    };
  }
).WebAssembly;

/**
 * All the memory that QuickJS has, in pages of 64 KB. Its own limit refuses one
 * huge piece but hardly counts many small ones, so this maximum is the real one.
 */
const memory = new Memory({
  initial: 16 * PAGES_PER_MB,
  maximum: (workerData as ThreadSettings).mostMemoryMb * PAGES_PER_MB,
});

/** Whether QuickJS last asked for memory and did not get it. */
let isFull = false;
const grow = memory.grow.bind(memory);
memory.grow = (pages) => {
  isFull = true;
  const before = grow(pages);
  isFull = false;
  return before;
};

const quickJs = await newQuickJSWASMModuleFromVariant(
  newVariant(variant, { wasmMemory: memory }),
);

function run(request: ThreadRequest): ThreadAnswer {
  const { code, input, timeoutMs, memoryMb, mostOutputMb } = request;
  const runtime = quickJs.newRuntime();
  runtime.setMemoryLimit(memoryMb * 1024 * 1024);
  runtime.setMaxStackSize(STACK_BYTES);
  const deadline = Date.now() + timeoutMs;
  runtime.setInterruptHandler(shouldInterruptAfterDeadline(deadline));
  const vm = runtime.newContext();
  const logs: string[] = [];
  const outOfMemory = {
    problem: `Your code used more than ${memoryMb} MB of memory and was stopped`,
  };
  isFull = false;

  try {
    const program = vm.unwrapResult(vm.evalCode(PROGRAM));
    const args = [
      vm.newString(code),
      vm.newString(input),
      vm.newFunction("writeLog", (line) => {
        logs.push(copyOut(vm, line, MOST_TEXT_LENGTH) ?? "");
      }),
    ];
    const result = vm.callFunction(program, vm.undefined, ...args);
    for (const handle of [program, ...args]) handle.dispose();

    if (result.error) {
      // The code was stopped, or broke even the describing of its error.
      result.error.dispose();
      if (Date.now() >= deadline) {
        return {
          problem: `Your code ran longer than ${timeoutMs / 1000} s and was stopped. Look for a loop that never ends`,
        };
      }
      return isFull
        ? outOfMemory
        : { problem: "Your code stopped with an error that cannot be shown" };
    }
    const [output, problem] = result.value.consume((answer) => [
      vm.getProp(answer, "output"),
      vm.getProp(answer, "problem"),
    ]) as [QuickJSHandle, QuickJSHandle];
    try {
      if (vm.typeof(problem) === "string") {
        const text = copyOut(vm, problem, 3 * MOST_TEXT_LENGTH);
        // With no memory left for the error itself, QuickJS throws null.
        return text === "InternalError: out of memory" ||
          (isFull && text === "null")
          ? outOfMemory
          : { problem: `Your code stopped with: ${text}` };
      }
      const text = copyOut(vm, output, mostOutputMb * 1024 * 1024);
      return text === null
        ? { problem: `Your code returned more than ${mostOutputMb} MB` }
        : { output: text, logs };
    } finally {
      output.dispose();
      problem.dispose();
    }
  } finally {
    dispose(vm);
  }
}

/**
 * Copies a text out of the sandbox, or gives null when it is longer than
 * allowed. The code cannot change what `length` says about a text.
 */
function copyOut(
  vm: QuickJSContext,
  text: QuickJSHandle,
  mostCharacters: number,
): string | null {
  if (vm.typeof(text) !== "string") return null;
  const length = vm
    .getProp(text, "length")
    .consume((handle) => vm.getNumber(handle));
  return length > mostCharacters ? null : vm.getString(text);
}

function dispose(vm: QuickJSContext) {
  const { runtime } = vm;
  vm.dispose();
  runtime.dispose();
}

parentPort?.on("message", (request: ThreadRequest) => {
  parentPort?.postMessage(run(request));
});
