import { PermanentError } from "@z8x/core/node-format";
import { checkSettings } from "@z8x/core/references";
import { describe, expect, test } from "vitest";
import { calculate, problemWithFormula } from "./formula";
import calculator from "./index";

const result = (formula: string, values = {}) =>
  calculate(formula, values).result;

test.for([
  // Order
  ["10 - 3 - 2", 5],
  ["2 + 3 * 4", 14],
  ["100 / 10 / 2", 5],
  ["(2 + 3) * 4", 20],
  ["((1 + 2) * (3 + 4)) - 1", 20],
  ["10 % 4 * 2", 4],
  ["-10 % 3", -1],
  [".5 * 4", 2],
  // Signs
  ["1 - -3", 4],
  ["--5", 5],
  ["-(2 + 3)", -5],
  ["6 × 2 ÷ 3 − 1", 3],
  // Functions
  ["round(2.6)", 3],
  ["round(1.005, 2)", 1.01],
  ["round(2.675, 2)", 2.68],
  ["ROUND(10 / 3, 2) + 1", 4.33],
  ["floor(-2.1)", -3],
  ["ceil(2.1)", 3],
  ["abs(floor(-4.5))", 5],
  // Precision
  ["0.1 + 0.2", 0.3],
  ["1234567890123 + 1", 1234567890124],
  ["999999999999999", 999999999999999],
  [`round(1${"0".repeat(300)}, 2)`, 1e300],
] as const)("%s = %d", ([formula, expected]) => {
  expect(result(formula)).toBe(expected);
});

test.for([
  ["   ", "ends too early"],
  ["1 +", "ends too early"],
  ["1 / (3 - 3)", "divides by zero"],
  ["1 % 0", "divides by zero"],
  ["(1 + 2", "never closed"],
  ["1 + 2)", "without an opening one"],
  ["* 5", "A number is missing before “*”"],
  ["2 3", "Something is missing before “3”"],
  ["1 & 2", "cannot use “&”"],
  ["sqrt(4)", "The functions are round, floor, ceil, abs"],
  ["1.2.3", "“1.2.3” in the formula is not a number"],
  ["round(1, 2.5)", "from 0 to 100"],
  ["abs(1, 2)", "at most 1"],
  ["round 2", "with brackets"],
  [`1${"0".repeat(309)}`, "too large"],
  [`17976931348623157${"0".repeat(292)}`, "too large"],
  [`${"(".repeat(50_000)}1`, "too long"],
] as const)("%s is refused", ([formula, message]) => {
  expect(() => result(formula)).toThrow(PermanentError);
  expect(() => result(formula)).toThrow(message);
});

describe("values", () => {
  test("are used by name, and shown in the formula", () => {
    expect(
      calculate("price * qty - price", { price: "₹1,200", qty: 3 }),
    ).toEqual({ result: 2400, formula: "1200 * 3 - 1200" });
    expect(result("कीमत * 2", { कीमत: "4" })).toBe(8);
  });

  test.for([
    ["1,234.50", 1234.5],
    ["₹1,00,000", 100000],
    ["₹1,200", 1200],
    ["100,000.50", 100000.5],
    ["$ 99.99", 99.99],
    ["99.99 €", 99.99],
    ["-₹500", -500],
    ["₹-500", -500],
    ["1.5e3", 1500],
    [" 42 ", 42],
    ["-17", -17],
    // An empty cell or form field means “nothing yet”.
    ["", 0],
    ["   ", 0],
  ] as const)("“%s” is %d", ([value, expected]) => {
    expect(result("x", { x: value })).toBe(expected);
  });

  test.for([
    "N/A",
    "12.5%",
    "--",
    "Infinity",
    "12 34",
    "1 000",
    "₹",
    ",",
    // These would be read as another number.
    "1.234,56",
    "1,5",
    "12,34",
    "1,2345",
    "1,00,00",
    "1.5,000",
    "0x10",
    "1₹200",
  ])("“%s” is not a number", (value) => {
    expect(() => result("x", { x: value })).toThrow(
      `The value “x” is not a number: “${value}”`,
    );
  });

  test("can never change what the formula does", () => {
    for (const x of ["1+1", "2) * (9", "round(1.5)"]) {
      expect(() => result("2 * x", { x })).toThrow("is not a number");
    }
    expect(calculate("1 - x", { x: "-3" })).toEqual({
      result: 4,
      formula: "1 - (-3)",
    });
  });

  test("very small and very large ones are written in full", () => {
    const shown = (x: number) => calculate("x", { x }).formula;
    expect(shown(1.5e-9)).toBe("0.0000000015");
    expect(shown(-1e-8)).toBe("(-0.00000001)");
    expect(shown(1.2345e25)).toBe("12345000000000000000000000");
  });

  test("need a name that the formula can use", () => {
    const accepts = (name: string) =>
      calculator.input.safeParse({ formula: "1", values: { [name]: "1" } })
        .success;
    expect(["price", "price_2", "कीमत"].every(accepts)).toBe(true);
    expect(["2nd", "unit price", "a-b", "", "Round"].some(accepts)).toBe(false);
    expect(() => result("constructor")).toThrow("neither one of its values");
  });
});

describe("before the values are known", () => {
  test.for([
    "price * 1.18",
    // Only the real values can tell whether these divide by zero or round well.
    "1 / (price - cost)",
    "10 % price",
    "round(price, cost)",
    "round(price / cost, 2)",
    `price * 1${"0".repeat(300)} * 1${"0".repeat(300)}`,
  ])("%s may be published", (formula) => {
    expect(problemWithFormula(formula, ["price", "cost"])).toBeNull();
  });

  test.for([
    ["1 +* 2", "A number is missing before “*”"],
    ["price * tax", "uses “tax”, which is neither one of its values"],
    ["price price", "Something is missing before"],
    ["(price", "never closed"],
    ["1 / 0", "divides by zero"],
    ["round(price, 2.5)", "from 0 to 100"],
    [`1${"0".repeat(309)}`, "too large"],
  ] as const)("%s is refused", ([formula, message]) => {
    expect(problemWithFormula(formula, ["price"])).toContain(message);
  });

  test("publishing finds it, also when the values are references", () => {
    const settings = { values: { price: "@<step-1.price>@" } };
    expect(
      checkSettings(calculator, { ...settings, formula: "price * tax" }),
    ).toEqual([
      { setting: "formula", message: expect.stringContaining("“tax”") },
    ]);
    expect(
      checkSettings(calculator, { ...settings, formula: "1 / price" }),
    ).toEqual([]);
  });
});
