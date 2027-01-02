import { defineNode, shown, z } from "@z8x/core/node-format";

/** Lets each thing through only once, over all runs of the workflow. */
export default defineNode({
  type: "remember",
  version: 1,
  name: "Remember",
  description: "Go on only with items that this workflow has not seen before",
  icon: "history",
  iconColour: "purple",
  input: z
    .object({
      key: z.string("Write what tells one item from another").meta(
        shown({
          title: "What makes an item the same",
          description:
            "A value that is different for each item, such as an order number or an email address. An item goes on only if this step has never seen its value before.",
          field: {
            kind: "text",
            placeholder: "@<SEPARATE_ITEMS_1.item.id>@",
          },
        }),
      ),
    })
    .refine(({ key }) => key.trim() !== "", {
      path: ["key"],
      error: "Write what tells one item from another",
    })
    .describe(
      "Skip items that an earlier run of this workflow has already passed on, such as orders that you have told your customer about. Test runs skip them too, but nothing they see is remembered.",
    ),
  output: z.object({ key: z.string().meta(shown({ title: "Its value" })) }),
  dashboard: {
    about: "Item",
    lines: [{ label: "Checked", text: "{items} new, {left-out} seen before" }],
    numbers: [
      { count: "items", one: "new item", many: "new items", short: "new" },
      {
        count: "left-out",
        one: "repeat left out",
        many: "repeats left out",
        short: "seen before",
      },
    ],
  },
  sideEffect: "read",
  run: async ({ items, tools }) => {
    const keyOf = (item: (typeof items)[number]) => item.input.key.trim();
    const seen = await tools.memory.seen(items.map(keyOf));
    const remember: string[] = [];
    return {
      items: items.flatMap((item) => {
        const key = keyOf(item);
        if (seen.has(key)) return [];
        // The next one with the same value is a repeat too.
        seen.add(key);
        remember.push(key);
        return [item.output({ key })];
      }),
      remember,
    };
  },
});
