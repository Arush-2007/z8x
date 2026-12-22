import { limits } from "@z8x/core/limits";
import {
  defineNode,
  type FailedItem,
  NodeError,
  type OutputItem,
  z,
} from "@z8x/core/node-format";

const output = z.object({
  /** What the code returned, or null. */
  result: z.json(),
  /** What it wrote with `console.log`. */
  logs: z.array(z.string()),
});

/**
 * Runs JavaScript that the customer writes, once for each item. The code reads
 * its values as `input`, such as `input.price`, and returns a value.
 */
export default defineNode({
  type: "code",
  version: 1,
  name: "Code",
  input: z.object({
    code: z.string("Write some code").regex(/\S/, "Write some code"),
    /** Filled in, and so always text: use `Number(input.price)` for a number. */
    values: z.record(z.string(), z.json()).default({}),
  }),
  output,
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
