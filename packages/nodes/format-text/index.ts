import { defineNode, shown, z } from "@z8x/core/node-format";

const changes = {
  none: (text: string) => text,
  upper: (text: string) => text.toUpperCase(),
  lower: (text: string) => text.toLowerCase(),
  trim: (text: string) => text.trim(),
};

/**
 * The example node. Its text can mix words with references to earlier steps,
 * which the engine fills in before the node runs.
 */
export default defineNode({
  type: "format-text",
  version: 1,
  name: "Format text",
  description:
    "Write a text with values from earlier steps, and change its case",
  icon: "case-sensitive",
  input: z
    .object({
      text: z.string("Write a text").meta(
        shown({
          title: "Text",
          description:
            "Type a text, or insert a reference to a previous node with the { } button.",
          field: {
            kind: "long-text",
            placeholder: "Hello @<GOOGLE_FORM_1.responses.Name>@",
          },
        }),
      ),
      change: z
        .enum(
          ["none", "upper", "lower", "trim"],
          "Choose a change from the list",
        )
        .default("none")
        .meta(
          shown({
            title: "Change",
            field: {
              kind: "choice",
              names: {
                none: "Leave as it is",
                upper: "UPPER CASE",
                lower: "lower case",
                trim: "Remove spaces at both ends",
              },
            },
          }),
        ),
    })
    .describe(
      "Write a text for the next steps. It is available downstream as text.",
    ),
  output: z.object({ text: z.string().meta(shown({ title: "Text" })) }),
  sideEffect: "none",
  run: ({ items }) => ({
    items: items.map((item) =>
      item.output({ text: changes[item.input.change](item.input.text) }),
    ),
  }),
});
