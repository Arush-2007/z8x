import { COMPARE_TO_HELP, comparison, matches } from "@z8x/core/compare";
import { defineNode, NodeError, shown, z } from "@z8x/core/node-format";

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
        "The value to test. Type a fixed value, or insert a reference to a previous node with the button “+ Field”.",
      ),
      compareTo: compareTo.describe(
        `Type a fixed value, or insert a reference to a previous node with the button “+ Field”. Compared as string unless both sides are valid numbers for greater/less than. ${COMPARE_TO_HELP}`,
      ),
    })
    .describe(
      "Compare two operands and route the workflow down the True or False output. Each side can be a fixed value or a reference to a previous node's output.",
    ),
  output: z.object({ result: z.boolean().meta(shown({ title: "Result" })) }),
  dashboard: { about: "Condition" },
  sideEffect: "none",
  branches: ["true", "false"],
  branchNames: () => ({ true: "True", false: "False" }),
  run: ({ items, tools }) => ({
    items: items.map((item) => {
      try {
        const result = matches(item.input, tools.timeZone);
        return item.output({ result }, { branch: String(result) });
      } catch (error) {
        // Such as one row of a sheet with a date that cannot be read.
        if (error instanceof NodeError) return item.fail(error);
        throw error;
      }
    }),
  }),
});
