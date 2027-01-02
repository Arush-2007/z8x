import { defineNode, merge, shown, z } from "@z8x/core/node-format";

/** Makes one message out of many items, such as a daily list of orders. */
export default defineNode({
  type: "combine-items",
  version: 1,
  name: "Combine items",
  description:
    "Make one text out of many items, such as a daily list of orders",
  icon: "combine",
  iconColour: "purple",
  input: z
    .object({
      /** Filled in once for each item. */
      line: z
        .string("Write the line to add for each item")
        .min(1, "Write the line to add for each item")
        .meta(
          shown({
            title: "Line",
            description:
              "Written once for each item, with that item's own values.",
            field: {
              kind: "long-text",
              placeholder: "- @<HTTP_REQUEST_1.body>@",
            },
          }),
        ),
      separator: z
        .string("The separator must be text")
        .default("\n")
        .meta(
          shown({
            title: "Between the lines",
            description: "A new line, unless you write something else.",
            field: { kind: "long-text" },
          }),
        ),
      /** These two appear once, filled in from the first item. */
      before: z
        .string("The text before the lines must be text")
        .default("")
        .meta(
          shown({
            title: "Before the lines",
            description: "Written once, at the top.",
            field: { kind: "long-text", placeholder: "Today's orders:" },
          }),
        ),
      after: z
        .string("The text after the lines must be text")
        .default("")
        .meta(
          shown({
            title: "After the lines",
            description: "Written once, at the end.",
            field: { kind: "long-text" },
          }),
        ),
    })
    .describe(
      "Make one text out of all the items that arrive. The text is available downstream as text.",
    ),
  output: z.object({
    text: z.string().meta(shown({ title: "Combined text" })),
    count: z.number().meta(shown({ title: "How many items were combined" })),
  }),
  items: "merged",
  dashboard: {
    about: "Text",
    lines: [
      {
        label: "Combined",
        text: "{arrived|item|items} combined into one text",
      },
    ],
    numbers: [
      { count: "arrived", one: "item combined", many: "items combined" },
    ],
  },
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
