import { inputItems, type NodeTools } from "@z8x/core/node-format";
import { describe, expect, test } from "vitest";
import { type Comparison, comparison, matches } from "./compare";
import condition from "./index";

const is = (
  value: string,
  operator: Comparison["operator"],
  compareTo = "",
  options: Partial<Comparison> = {},
) => matches(comparison.parse({ value, operator, compareTo, ...options }));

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

describe("larger and smaller", () => {
  test("compares numbers, not letters", () => {
    expect(is("10", "greater_than", "9")).toBe(true);
    expect(is(" 7 ", "greater_than", " 5 ")).toBe(true);
    expect(is("9", "less_than", "10")).toBe(true);
    expect(is("5", "less_than", "5")).toBe(false);
  });

  test("a missing value is not 0, and other text has no order", () => {
    expect(is("", "less_than", "2")).toBe(false);
    expect(is("", "greater_than", "-1")).toBe(false);
    expect(is("5", "greater_than", "")).toBe(false);
    expect(is("abc", "greater_than", "1")).toBe(false);
    expect(is("1", "less_than", "abc")).toBe(false);
  });

  test("money can be compared once its signs are ignored", () => {
    const options = { ignoreCharacters: "₹," };
    expect(is("₹18,400.00", "greater_than", "₹13,500.00")).toBe(false);
    expect(is("₹18,400.00", "greater_than", "₹13,500.00", options)).toBe(true);
    expect(is("N/A", "greater_than", "5", options)).toBe(false);
  });

  test("ignoring characters never changes the number", () => {
    expect(is("-5", "less_than", "3", { ignoreCharacters: "- " })).toBe(true);
    expect(is("18.5", "greater_than", "100", { ignoreCharacters: "." })).toBe(
      false,
    );
  });
});

describe("contains", () => {
  test("finds a part of the text", () => {
    expect(is("hello world", "contains", "world")).toBe(true);
    expect(is("hello", "not_contains", "world")).toBe(true);
  });

  test("nothing contains an empty text", () => {
    expect(is("hello", "contains", "")).toBe(false);
    expect(is("hello", "not_contains", "")).toBe(true);
    expect(is("a-b", "contains", "-", { ignoreCharacters: "-" })).toBe(false);
  });
});

describe("equals", () => {
  test("is exact unless asked otherwise", () => {
    expect(is("RJ", "equals", "rj")).toBe(false);
    expect(is("0001", "equals", "1")).toBe(false);
    expect(is("", "equals", "")).toBe(true);
    expect(is("RJ", "equals", "rj", { ignoreCase: true })).toBe(true);
    expect(is("RJ", "not_equals", "rj", { ignoreCase: true })).toBe(false);
    expect(
      is("RJ-09 AB 1234", "equals", "rj09ab1234", {
        ignoreCharacters: "- ",
        ignoreCase: true,
      }),
    ).toBe(true);
  });

  test("as numbers, long ids stay exact", () => {
    const options = { asNumbers: true };
    expect(is("0001", "equals", "1", options)).toBe(true);
    expect(is("1.0", "equals", "1", options)).toBe(true);
    expect(is("0001", "not_equals", "2", options)).toBe(true);
    expect(
      is("12345678901234567", "equals", "12345678901234568", options),
    ).toBe(false);
    expect(
      is("0012345678901234567", "equals", "12345678901234567", options),
    ).toBe(true);
    expect(
      is("₹0.00", "equals", "0", { ...options, ignoreCharacters: "₹" }),
    ).toBe(true);
  });

  test("as numbers, other text is compared as text", () => {
    const options = { asNumbers: true, ignoreCase: true };
    expect(is("RJ", "equals", "rj", options)).toBe(true);
    expect(is("abc", "equals", "1", options)).toBe(false);
    expect(is("", "equals", "0", options)).toBe(false);
  });
});

test("spaces and an empty list count as empty", () => {
  for (const value of ["", "  ", "[]"]) {
    expect(is(value, "is_empty")).toBe(true);
    expect(is(value, "is_not_empty")).toBe(false);
  }
  expect(is("0", "is_empty")).toBe(false);
});
