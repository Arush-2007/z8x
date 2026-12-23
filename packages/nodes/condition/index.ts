import { comparison, matches } from "@z8x/core/compare";
import { defineNode, shown, z } from "@z8x/core/node-format";

const { value, compareTo } = comparison.shape;

/** Sorts the items of a list into two branches. */
export default defineNode({
  type: "condition",
  version: 1,
  name: "Condition",
  description: "Branch to True or False based on a rule",
  icon: "funnel",
  input: comparison
    .extend({
      value: value.describe(
        "The value to test. Type a fixed value, or insert a reference to a previous node with the { } button.",
      ),
      compareTo: compareTo.describe(
        "Type a fixed value, or insert a reference to a previous node with the { } button. Compared as string unless both sides are valid numbers for greater/less than.",
      ),
    })
    .describe(
      "Compare two operands and route the workflow down the True or False output. Each side can be a fixed value or a reference to a previous node's output.",
    ),
  output: z.object({ result: z.boolean().meta(shown({ title: "Result" })) }),
  sideEffect: "none",
  branches: ["true", "false"],
  branchNames: () => ({ true: "True", false: "False" }),
  run: ({ items }) => ({
    items: items.map((item) => {
      const result = matches(item.input);
      return item.output({ result }, { branch: String(result) });
    }),
  }),
});
