import type { CodeRunner } from "@z8x/core/contracts";
import {
  inputItems,
  type NodeTools,
  PermanentError,
} from "@z8x/core/node-format";
import { expect, test } from "vitest";
import code from "./index";

const run = (runner: CodeRunner["run"], values: object[]) =>
  code.run?.({
    items: inputItems(
      values.map((given, index) => ({
        input: code.input.parse({ code: "return input.n", values: given }),
        key: `key-${index}`,
      })),
    ),
    connection: null,
    tools: { code: { run: runner } } as NodeTools,
    resumed: null,
  });

test("gives the code its values as `input`, with the limits", async () => {
  const requests: unknown[] = [];
  const result = await run(
    async (request) => {
      requests.push(request);
      return { output: request.input, logs: ["hi"] };
    },
    [{ n: "1" }],
  );
  expect(requests).toEqual([
    {
      code: "return input.n",
      input: { n: "1" },
      timeoutMs: 1_000,
      memoryMb: 64,
    },
  ]);
  expect(result).toMatchObject({
    items: [{ data: { result: { n: "1" }, logs: ["hi"] } }],
  });
});

test("runs one item at a time, and one failure leaves the others alone", async () => {
  let running = 0;
  let most = 0;
  const result = await run(
    async ({ input }) => {
      most = Math.max(most, ++running);
      await new Promise((done) => setTimeout(done, 1));
      running--;
      if (JSON.stringify(input) === '{"n":"2"}') throw new PermanentError("no");
      return { output: null, logs: [] };
    },
    [{ n: "1" }, { n: "2" }, { n: "3" }],
  );
  expect(most).toBe(1);
  expect(result).toMatchObject({
    items: [
      { from: [0] },
      { from: [1], error: { message: "no" } },
      { from: [2] },
    ],
  });
});
