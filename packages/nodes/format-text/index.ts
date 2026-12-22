import { defineNode, z } from "@z8x/core/node-format";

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
  input: z.object({
    text: z.string("Write a text"),
    change: z
      .enum(["none", "upper", "lower", "trim"], "Choose a change from the list")
      .default("none"),
  }),
  output: z.object({ text: z.string() }),
  sideEffect: "none",
  run: ({ items }) => ({
    items: items.map((item) =>
      item.output({ text: changes[item.input.change](item.input.text) }),
    ),
  }),
});
