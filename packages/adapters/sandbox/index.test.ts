import type { Json } from "@z8x/core/contracts";
import { limits } from "@z8x/core/limits";
import { PermanentError } from "@z8x/core/node-format";
import { describe, expect, test } from "vitest";
import { createCodeRunner } from "./index";

const runner = createCodeRunner();
const run = (
  code: string,
  input: Json = {},
  timeoutMs: number = limits.codeTimeoutMs,
) => runner.run({ code, input, timeoutMs, memoryMb: limits.codeMemoryMb });
const outputOf = async (code: string, input?: Json) =>
  (await run(code, input)).output;

describe("data in and out", () => {
  test("the code reads `input` and returns data", async () => {
    expect(
      await outputOf(
        `return input.rows
           .filter((row) => row.amount > 100)
           .map((row) => ({ id: row.id, tax: row.amount * 0.18 })); // done`,
        {
          rows: [
            { id: "a", amount: 50 },
            { id: "b", amount: 200 },
          ],
        },
      ),
    ).toEqual([{ id: "b", tax: 36 }]);
    expect(await outputOf("return { a: 1, b: [2], c: null }")).toEqual({
      a: 1,
      b: [2],
      c: null,
    });
  });

  test("returning nothing, or a function, gives null", async () => {
    expect(await outputOf("const x = 1;")).toBeNull();
    expect(await outputOf("return () => 1;")).toBeNull();
  });

  test("text arrives unchanged, and is never read as code", async () => {
    const text = `"; throw 1; //\u2028\u2029 \\ नमस्ते`;
    expect(await outputOf("return input.text", { text })).toBe(text);
  });

  test("keeps what the code logs, up to a limit", async () => {
    const { logs } = await run('console.log("total", { n: 1 }, undefined)');
    expect(logs).toEqual(['total {"n":1} undefined']);
    const many = await run("for (let i = 0; i < 500; i++) console.log(i)");
    expect(many.logs).toHaveLength(100);
  });
});

describe("mistakes in the code", () => {
  test.for([
    ["throw new Error('boom')", "Error: boom"],
    ["throw 'plain'", "plain"],
    ["return (((", "SyntaxError"],
    ["return missing", "'missing' is not defined"],
    ["total = 1", "'total' is not defined"],
    ["const o = {}; o.o = o; return o", "circular"],
    ["const f = () => f(); return f()", "stack overflow"],
    ["JSON.stringify = () => 1; throw null", "null"],
  ] as const)("%s", async ([code, message]) => {
    const error = await run(code).catch((thrown) => thrown);
    expect(error).toBeInstanceOf(PermanentError);
    expect(error.message).toContain(message);
  });
});

describe("limits", () => {
  test("a loop that never ends is stopped at the time limit", async () => {
    await expect(run("while (true) {}", {}, 100)).rejects.toThrow(
      "ran longer than 0.1 s",
    );
  });

  test("code that cannot be stopped from inside loses its thread", async () => {
    // One long calculation, in which the sandbox never looks at the time.
    const code = "return Array(9).fill(7n ** 300000n).join()";
    await expect(run(code, {}, 100)).rejects.toThrow("so it was ended");
    expect(await outputOf("return 1")).toBe(1);
  });

  test("code cannot use more than its memory", async () => {
    await expect(run("return Array(1e9).fill(0)")).rejects.toThrow(
      "more than 64 MB",
    );
    expect(await outputOf("return 1")).toBe(1);
  });

  test("the rest of the program goes on while code runs", async () => {
    let ticks = 0;
    const timer = setInterval(() => ticks++, 10);
    await run("while (true) {}", {}, 300).catch(() => {});
    clearInterval(timer);
    expect(ticks).toBeGreaterThan(10);
  });

  test("more jobs than threads all finish, each with its own answer", async () => {
    const answers = await Promise.all(
      Array.from({ length: 20 }, (_, n) => outputOf("return input.n", { n })),
    );
    expect(answers).toEqual(Array.from({ length: 20 }, (_, n) => n));
  });
});

test("the code reaches nothing outside, and leaves nothing behind", async () => {
  expect(
    await outputOf(
      `return ["process", "require", "fetch", "setTimeout", "WebAssembly", "Worker"]
         .filter((name) => name in globalThis)`,
    ),
  ).toEqual([]);
  await expect(run('return import("node:fs").then(String)')).resolves.toEqual({
    output: {},
    logs: [],
  });

  await run("globalThis.left = 1; Object.prototype.left = 1");
  expect(await outputOf("return [typeof left, typeof ({}).left]")).toEqual([
    "undefined",
    "undefined",
  ]);
});
