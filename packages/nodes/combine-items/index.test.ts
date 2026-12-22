import { inputItems, type NodeTools } from "@z8x/core/node-format";
import { expect, test } from "vitest";
import combine from "./index";

const run = (settings: object[]) =>
  combine.run?.({
    items: inputItems(
      settings.map((given, index) => ({
        input: combine.input.parse(given),
        key: `key-${index}`,
      })),
    ),
    connection: null,
    tools: {} as NodeTools,
    resumed: null,
  });

test("makes one message out of many items, and remembers all of them", async () => {
  const around = { before: "Today:\n", after: "\nThat is all." };
  expect(
    await run([
      { line: "- Asha", ...around },
      { line: "- Ravi", ...around },
    ]),
  ).toEqual({
    items: [
      {
        data: { text: "Today:\n- Asha\n- Ravi\nThat is all.", count: 2 },
        from: [0, 1],
        branch: null,
      },
    ],
  });
});

test("joins with the text the customer chose", async () => {
  expect(
    await run(["a", "b", "c"].map((line) => ({ line, separator: ", " }))),
  ).toMatchObject({ items: [{ data: { text: "a, b, c", count: 3 } }] });
});
