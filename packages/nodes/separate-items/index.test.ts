import { inputItems } from "@z8x/core/node-format";
import { expect, test } from "vitest";
import separateItems from ".";

const run = (...lists: string[]) =>
  separateItems.run?.({
    items: inputItems(
      lists.map((list, index) => ({ input: { list }, key: `key-${index}` })),
    ),
    connection: null,
    tools: {} as never,
    resumed: null,
  });

test("gives one item for each entry, and nothing for an empty list", async () => {
  expect(await run('["a",{"b":null}]', "[]", " [3] ")).toMatchObject({
    items: [
      { data: { item: "a", number: 1 }, from: [0] },
      { data: { item: { b: null }, number: 2 }, from: [0] },
      { data: { item: 3, number: 1 }, from: [2] },
    ],
  });
});

test.each(["order 1001", '{"orders":[]}', "7", "[1,"])(
  "says that “%s” is not a list",
  async (text) => {
    expect(await run(text, "[1]")).toMatchObject({
      items: [
        {
          error: {
            message: expect.stringContaining(`This is not a list: “${text}”`),
          },
        },
        { data: { item: 1 } },
      ],
    });
  },
);
