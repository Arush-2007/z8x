import { defineNode, merge, z } from "@z8x/core/node-format";

/** Makes one message out of many items, such as a daily list of orders. */
export default defineNode({
  type: "combine-items",
  version: 1,
  name: "Combine items",
  input: z.object({
    /** Filled in once for each item. */
    line: z
      .string("Write the line to add for each item")
      .min(1, "Write the line to add for each item"),
    separator: z.string("The separator must be text").default("\n"),
    /** These two appear once, filled in from the first item. */
    before: z.string("The text before the lines must be text").default(""),
    after: z.string("The text after the lines must be text").default(""),
  }),
  output: z.object({ text: z.string(), count: z.number() }),
  items: "merged",
  sideEffect: "none",
  run: ({ items }) => {
    const [first] = items;
    const lines = items.map(({ input }) => input.line);
    return {
      items: [
        merge(items, {
          text: `${first?.input.before ?? ""}${lines.join(first?.input.separator)}${first?.input.after ?? ""}`,
          count: items.length,
        }),
      ],
    };
  },
});
