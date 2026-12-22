import { defineNode, NodeError, z } from "@z8x/core/node-format";
import { calculate, isValueName } from "./formula";

/**
 * Works out a formula such as `price * 1.18`. The formula itself is never filled
 * in, because a value such as `1+1` would change what it means. Its values come
 * from `values`, by name.
 */
export default defineNode({
  type: "calculator",
  version: 1,
  name: "Calculator",
  input: z.object({
    formula: z.string("Write a formula").regex(/\S/, "Write a formula"),
    values: z
      .record(
        z.string().refine(isValueName, {
          error:
            "A value's name has only letters, digits and _, starts with a letter, and is not round, floor, ceil or abs",
        }),
        z.union([z.string(), z.number()], "A value must be text or a number"),
      )
      .default({}),
  }),
  output: z.object({
    result: z.number(),
    /** The formula with its numbers, which shows why the result is what it is. */
    formula: z.string(),
  }),
  neverFilled: ["formula"],
  sideEffect: "none",
  run: ({ items }) => ({
    items: items.map((item) => {
      try {
        return item.output(calculate(item.input.formula, item.input.values));
      } catch (error) {
        if (error instanceof NodeError) return item.fail(error);
        throw error;
      }
    }),
  }),
});
