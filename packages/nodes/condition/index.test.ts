import { comparison } from "@z8x/core/compare";
import { inputItems, type NodeTools } from "@z8x/core/node-format";
import { expect, test } from "vitest";
import condition from "./index";

test("sorts the items of one list into both branches", async () => {
  const result = await condition.run?.({
    items: inputItems(
      ["500", "50", "700"].map((value) => ({
        input: comparison.parse({
          value,
          operator: "greater_than",
          compareTo: "100",
        }),
        key: value,
      })),
    ),
    connection: null,
    tools: {} as NodeTools,
    resumed: null,
  });
  expect(result).toEqual({
    items: [
      { data: { result: true }, from: [0], branch: "true" },
      { data: { result: false }, from: [1], branch: "false" },
      { data: { result: true }, from: [2], branch: "true" },
    ],
  });
});
