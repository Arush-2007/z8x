import { limits } from "@z8x/core/limits";
import {
  defineNode,
  type FailedItem,
  NodeError,
  type OutputItem,
  shown,
  z,
} from "@z8x/core/node-format";

const output = z.object({
  /** What the code returned, or null. */
  result: z
    .json()
    .meta(shown({ title: "Result (whatever your code returns)" })),
  /** What it wrote with `console.log`. */
  logs: z.array(z.string()).meta(shown({ title: "Console output" })),
});

const EXAMPLE = `// 'input' holds the values listed below.
// Return the value this step should pass on.
return {
  greeting: "Hello, " + input.name,
};`;

/**
 * Runs JavaScript that the customer writes, once for each item. The code reads
 * its values as `input`, such as `input.price`, and returns a value.
 */
export default defineNode({
  type: "code",
  version: 1,
  name: "Code",
  description:
    "Run your own JavaScript on data from earlier steps and return a value — filter, map, reshape, or compute anything",
  icon: "code-xml",
  input: z
    .object({
      code: z
        .string("Write some code")
        .regex(/\S/, "Write some code")
        .meta(
          shown({
            title: "Code",
            description:
              "Runs in a secure sandbox: no network, files, or imports, and a 1-second time limit. Return plain data (objects, arrays, strings, numbers) — anything a workflow can carry.",
            field: { kind: "code", placeholder: EXAMPLE },
          }),
        ),
      /** Filled in, and so always text: use `Number(input.price)` for a number. */
      values: z
        .record(z.string(), z.json())
        .default({})
        .meta(
          shown({
            title: "Values",
            description:
              "The values from earlier steps that the code reads, by name. The value price is input.price. Each one is text: use Number(input.price) for a number.",
            field: { kind: "name-and-value" },
          }),
        ),
    })
    .describe(
      "Run JavaScript on data from earlier steps. Read from input and return a value — it's available downstream as result.",
    ),
  output,
  dashboard: {
    about: "Code",
    output: { logs: "length" },
    lines: [
      {
        label: "Done",
        text: "Returned a value",
        when: { kept: "logs", is: "0" },
      },
      {
        label: "Done",
        text: "Returned a value, wrote {logs|line|lines} to the console",
      },
      { label: "Done", text: "Returned a value" },
    ],
  },
  neverFilled: ["code"],
  sideEffect: "none",
  run: async ({ items, tools }) => {
    const results: (OutputItem<z.infer<typeof output>> | FailedItem)[] = [];
    // One at a time, so that a long list does not hold up the code of other runs.
    for (const item of items) {
      const { code, values } = item.input;
      try {
        const { output: result, logs } = await tools.code.run({
          code,
          input: values,
          timeoutMs: limits.codeTimeoutMs,
          memoryMb: limits.codeMemoryMb,
        });
        results.push(item.output({ result, logs }));
      } catch (error) {
        if (!(error instanceof NodeError)) throw error;
        results.push(item.fail(error));
      }
    }
    return { items: results };
  },
});
