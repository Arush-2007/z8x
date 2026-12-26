import { defineNode, NodeError, shown, z } from "@z8x/core/node-format";
import { calculate, isValueName, problemWithFormula } from "./formula";

/**
 * Works out a formula such as `price * 1.18`. The formula itself is never filled
 * in, because a value such as `1+1` would change what it means. Its values come
 * from `values`, by name.
 */
export default defineNode({
  type: "calculator",
  version: 1,
  name: "Calculator",
  description:
    "Do arithmetic on values from earlier steps — add, subtract, multiply, divide, remainder, and round",
  icon: "calculator",
  input: z
    .object({
      formula: z
        .string("Write a formula")
        .regex(/\S/, "Write a formula")
        .meta(
          shown({
            title: "Expression",
            description:
              "Use the braces key to pull in a value from an earlier step. % gives the remainder after dividing — for a percentage, multiply and divide by 100.",
            field: { kind: "formula", placeholder: "e.g. 1200 * 1.18" },
          }),
        ),
      values: z
        .record(
          z.string().refine(isValueName, {
            error:
              "A value's name has only letters, digits and _, starts with a letter, and is not round, floor, ceil or abs",
          }),
          z.union([z.string(), z.number()], "A value must be text or a number"),
        )
        .default({})
        .meta(
          shown({
            title: "Values",
            description:
              "The values from earlier steps that the expression uses, by name.",
            field: { kind: "name-and-value" },
          }),
        ),
    })
    .superRefine(({ formula, values }, context) => {
      const message = problemWithFormula(formula, Object.keys(values));
      if (message) {
        context.addIssue({ code: "custom", path: ["formula"], message });
      }
    })
    .describe(
      "Work out a number from earlier steps. The answer is available downstream as result.",
    ),
  output: z.object({
    result: z.number().meta(shown({ title: "Result" })),
    /** The formula with its numbers, which shows why the result is what it is. */
    formula: z
      .string()
      .meta(shown({ title: "Expression that was calculated" })),
  }),
  dashboard: {
    output: { formula: "value", result: "range" },
    about: "Calculation",
    numbers: [
      { count: "items", one: "result", many: "results" },
      { count: "least", of: "result", one: "smallest", many: "smallest" },
      { count: "average", of: "result", one: "average", many: "average" },
      { count: "most", of: "result", one: "largest", many: "largest" },
    ],
    lines: [
      {
        label: "Calculated",
        text: "{formula} = {result.sum}",
        when: { items: 1 },
      },
      {
        label: "Calculated",
        text: "{items|result|results} from {result.least} to {result.most}",
      },
      { label: "Calculated", text: "{items|result|results}" },
    ],
  },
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
