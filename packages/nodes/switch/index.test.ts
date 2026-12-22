import type { JsonObject } from "@z8x/core/contracts";
import {
  inputItems,
  type NodeTools,
  type OutputItem,
} from "@z8x/core/node-format";
import { expect, test } from "vitest";
import choice from "./index";

const over = (id: string, compareTo: string) => ({
  id,
  name: `Over ${compareTo}`,
  operator: "greater_than",
  compareTo,
});

/** Runs the same cases for each value, and returns each item's branch and data. */
async function sort(values: string[], cases: object[]) {
  const result = await choice.run?.({
    items: inputItems(
      values.map((value) => ({
        input: choice.input.parse({
          cases: cases.map((one) => ({ ...one, value })),
        }),
        key: value,
      })),
    ),
    connection: null,
    tools: {} as NodeTools,
    resumed: null,
  });
  if (!result || result.outcome) throw new Error("It returns items");
  return (result.items as OutputItem<{ matched: string }>[]).map(
    ({ branch, data }) => [branch, data.matched],
  );
}

test("each item goes to the first case it fits", async () => {
  expect(
    await sort(
      ["1500", "50", "300", ""],
      [over("a", "1000"), over("b", "100")],
    ),
  ).toEqual([
    ["a", "Over 1000"],
    ["otherwise", "otherwise"],
    ["b", "Over 100"],
    ["otherwise", "otherwise"],
  ]);
});

test("the branches follow the cases, also in an unfinished draft", () => {
  if (typeof choice.branches !== "function")
    throw new Error("It is a function");
  expect(choice.branches({ cases: [{ id: "a" }, { id: "b" }] })).toEqual([
    "a",
    "b",
    "otherwise",
  ]);
  const unfinished: JsonObject[] = [
    {},
    { cases: null },
    { cases: "a" },
    { cases: [null, {}, { id: 7 }, { id: "" }] },
  ];
  for (const settings of unfinished) {
    expect(choice.branches(settings)).toEqual(["otherwise"]);
  }
});

test("refuses no cases, and two with the same branch", () => {
  const refusal = (cases: object[]) =>
    choice.input.safeParse({
      cases: cases.map((one) => ({ ...one, value: "1" })),
    }).error?.issues[0]?.message;
  expect(refusal([])).toBe("Add at least one case");
  expect(refusal([over("a", "1"), over("a", "2")])).toBe(
    "Two cases have the same id",
  );
  expect(refusal([over("otherwise", "1")])).toBe(
    "A case cannot have the id otherwise",
  );
});
