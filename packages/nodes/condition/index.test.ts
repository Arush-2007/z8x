import { comparison } from "@z8x/core/compare";
import { inputItems, type NodeTools } from "@z8x/core/node-format";
import { expect, test } from "vitest";
import condition from "./index";

const sort = (values: string[], operator: string, compareTo: string) =>
  condition.run?.({
    items: inputItems(
      values.map((value) => ({
        input: comparison.parse({ value, operator, compareTo }),
        key: value,
      })),
    ),
    connection: null,
    tools: { timeZone: "Asia/Kolkata" } as NodeTools,
    resumed: null,
  });

test("sorts the items of one list into both branches", async () => {
  expect(await sort(["500", "50", "700"], "greater_than", "100")).toEqual({
    items: [
      { data: { result: true }, from: [0], branch: "true" },
      { data: { result: false }, from: [1], branch: "false" },
      { data: { result: true }, from: [2], branch: "true" },
    ],
  });
});

test("a date that cannot be read fails alone", async () => {
  const dates = ["2020-01-31", "31/01/2020", ""];
  expect(await sort(dates, "before", "7 days ago")).toMatchObject({
    items: [
      { branch: "true" },
      { error: { message: expect.stringContaining("“31/01/2020”") } },
      { branch: "false" },
    ],
  });
});
