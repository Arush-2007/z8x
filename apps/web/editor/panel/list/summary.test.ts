import type { JsonObject } from "@z8x/core/contracts";
import { describeNodes } from "@z8x/core/node-format";
import { nodes } from "@z8x/nodes";
import { expect, test } from "vitest";
import { summaryOf } from "./summary";

const itemsOf = (type: string, list: string) => {
  const node = describeNodes(nodes).find((one) => one.type === type);
  return node?.input.properties?.[list]?.items ?? {};
};

test.each<[JsonObject, string]>([
  [{}, ""],
  [
    { letters: "upper", keep: "letters-digits" },
    "UPPER CASE · only letters and digits",
  ],
  [{ keep: "mobile" }, "Only a mobile number · else keep it as written"],
  [
    { leaveOut: ["hyphens", "dots"], letters: "upper" },
    "UPPER CASE · leave out hyphens, dots",
  ],
  [
    { mustBe: "whole-number", ifUnfit: "stop" },
    "Must be a whole number · else stop the run",
  ],
  // Nothing uses these two.
  [
    { keep: "number", leaveOut: ["dots"], ifUnfit: "empty" },
    "Only the number · else leave it empty",
  ],
  [{ ifUnfit: "stop", find: "$&" }, "Replace “$&”"],
  [{ most: 12 }, "At most 12 characters"],
])("a value with %j is: %s", (item, words) => {
  expect(summaryOf(item, itemsOf("format-text", "values"))).toBe(words);
});

test("says how numbers look, also as they are at first", () => {
  const items = itemsOf("google-sheets-format", "numberFormats");
  expect(summaryOf({ columns: ["TOTAL", "PAID"] }, items)).toBe(
    "TOTAL, PAID · Rupees",
  );
  expect(
    summaryOf({ columns: ["ODO"], showAs: "unit", unit: "km" }, items),
  ).toBe("ODO · Number with a unit · km");
});
