import { defineNode, z } from "@z8x/core/node-format";
import { comparison, matches } from "./compare";

/** Sorts the items of a list into two branches. */
export default defineNode({
  type: "condition",
  version: 1,
  name: "Condition",
  input: comparison,
  output: z.object({ result: z.boolean() }),
  sideEffect: "none",
  branches: ["true", "false"],
  run: ({ items }) => ({
    items: items.map((item) => {
      const result = matches(item.input);
      return item.output({ result }, { branch: String(result) });
    }),
  }),
});
