import type { Json } from "@z8x/core/contracts";
import {
  defineNode,
  type ItemsResult,
  PermanentError,
  shown,
  z,
} from "@z8x/core/node-format";

type Result = ItemsResult<{ item: Json; number: number }>["items"][number];

/** Turns a list inside one item, such as 50 orders, into items of its own. */
export default defineNode({
  type: "separate-items",
  version: 1,
  name: "Separate items",
  description: "Make one item out of each entry of a list, such as 50 orders",
  icon: "rows-3",
  input: z
    .object({
      list: z
        .string("Choose the list to take apart")
        .min(1, "Choose the list to take apart")
        .meta(
          shown({
            title: "List",
            description:
              "Insert a list from a previous node with the button “+ Field”. The steps after this one run once for each entry.",
            field: {
              kind: "long-text",
              placeholder: "@<HTTP_REQUEST_1.body.orders>@",
            },
          }),
        ),
    })
    .describe(
      "Take a list apart, so that the steps after this one run once for each entry. If the list is empty, this path ends here.",
    ),
  output: z.object({
    item: z.json().meta(shown({ title: "The entry" })),
    number: z.number().meta(shown({ title: "Its number, from 1" })),
  }),
  items: "many",
  dashboard: {
    about: "Item",
    lines: [
      {
        label: "Separated",
        text: "{items|item|items} made from {arrived|list|lists}",
      },
    ],
    numbers: [{ count: "items", one: "item made", many: "items made" }],
  },
  sideEffect: "none",
  run: ({ items }) => ({
    items: items.flatMap((item): Result | Result[] => {
      const list = listIn(item.input.list);
      return list
        ? list.map((entry, index) =>
            item.output({ item: entry, number: index + 1 }),
          )
        : item.fail(notAList(item.input.list));
    }),
  }),
});

function listIn(text: string): Json[] | null {
  try {
    const value: Json = JSON.parse(text);
    return Array.isArray(value) ? value : null;
  } catch {
    return null;
  }
}

function notAList(text: string): PermanentError {
  const shownPart = text.length > 100 ? `${text.slice(0, 100)}…` : text;
  return new PermanentError(
    `This is not a list: “${shownPart}”. Insert the whole list, such as the orders in an answer, and not one value of it`,
  );
}
