import { Worker } from "node:worker_threads";
import type { CodeRequest, CodeRunner } from "@z8x/core/contracts";
import { limits } from "@z8x/core/limits";
import { PermanentError } from "@z8x/core/node-format";
import type { ThreadAnswer, ThreadRequest, ThreadSettings } from "./thread";

const THREADS = 2;

/** For QuickJS itself and the input, on top of what the code may use. */
const ROOM_MB = 16;

/**
 * The code is stopped from inside at its time limit. If that does not work, such
 * as during one very long search in a text, the whole thread is stopped.
 */
const GRACE_MS = 2_000;

interface Job {
  request: ThreadRequest;
  resolve(answer: ThreadAnswer): void;
  reject(error: Error): void;
}

/**
 * The `CodeRunner` for code that customers write. It runs on threads of its own,
 * so code that uses its whole time limit does not hold up other runs. `thread.ts`
 * has the sandbox itself.
 */
export function createCodeRunner(): CodeRunner {
  const waiting: Job[] = [];
  const idle: Worker[] = [];
  let started = 0;

  function next() {
    if (waiting.length === 0) return;
    const thread = idle.pop() ?? (started < THREADS ? start() : undefined);
    const job = thread && waiting.shift();
    if (job) give(thread, job);
  }

  function start(): Worker {
    started++;
    return startThread();
  }

  function give(thread: Worker, { request, resolve, reject }: Job) {
    const finish = () => {
      clearTimeout(timer);
      thread.off("message", answered).off("error", broken).off("exit", broken);
    };
    const lose = (reason: string) => {
      finish();
      // It may still report why it broke. Without a listener that would end the
      // whole program.
      thread.on("error", () => {});
      void thread.terminate();
      started--;
      reject(new PermanentError(reason));
      next();
    };
    const answered = (answer: ThreadAnswer) => {
      finish();
      thread.unref();
      idle.push(thread);
      resolve(answer);
      next();
    };
    const broken = (reason: unknown) => {
      console.error("A sandbox thread ended by itself:", reason);
      lose("Your code broke the sandbox it runs in");
    };
    const timer = setTimeout(
      () => lose("Your code did not stop at its time limit, so it was ended"),
      request.timeoutMs + GRACE_MS,
    );
    thread.on("message", answered).on("error", broken).on("exit", broken);
    // Only a thread with work keeps the program running.
    thread.ref();
    thread.postMessage(request);
  }

  return {
    async run({ input, ...request }: CodeRequest) {
      const answer = await new Promise<ThreadAnswer>((resolve, reject) => {
        const job = {
          ...request,
          input: JSON.stringify(input),
          mostOutputMb: limits.megabytesPerCodeResult,
        };
        waiting.push({ request: job, resolve, reject });
        next();
      });
      if ("problem" in answer) throw new PermanentError(answer.problem);
      return { output: parse(answer.output), logs: answer.logs };
    },
  };
}

function startThread(): Worker {
  // `apps/worker/build.mjs` bundles the thread into a file next to `main.js`.
  const file = import.meta.url.endsWith(".ts")
    ? "./thread.ts"
    : "./sandbox-thread.js";
  // The thread has no use for our settings, so it does not get them.
  const settings: ThreadSettings = {
    mostMemoryMb: limits.codeMemoryMb + ROOM_MB,
  };
  return new Worker(new URL(file, import.meta.url), {
    env: {},
    workerData: settings,
    // A second barrier, for anything that gets past the limits in the sandbox.
    resourceLimits: { maxOldGenerationSizeMb: 128 },
  });
}

function parse(output: string) {
  try {
    return JSON.parse(output);
  } catch {
    throw new PermanentError("Your code returned something that is not data");
  }
}
