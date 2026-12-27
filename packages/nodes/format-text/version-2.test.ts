import {
  inputItems,
  type NodeTools,
  PermanentError,
} from "@z8x/core/node-format";
import { describe, expect, test } from "vitest";
import formatText from "./version-2";

async function format(...values: object[]) {
  const result = await formatText.run?.({
    items: inputItems([
      { input: formatText.input.parse({ values }), key: "1" },
    ]),
    connection: null,
    tools: { timeZone: "Asia/Kolkata" } as NodeTools,
    resumed: null,
  });
  const [item] = result && "items" in result ? result.items : [];
  if (!item || "error" in item) throw item?.error;
  return item.data.values;
}

/** What becomes of one text. */
const make = async (text: string, how: object = {}) =>
  (await format({ name: "x", text, ...how })).x;

const problemsWith = (...values: object[]) =>
  formatText.input
    .safeParse({ values })
    .error?.issues.map(({ path, message }) => `${path.join(".")}: ${message}`);

test("gives each value by its name", async () => {
  expect(
    await format(
      { name: " NAME ", text: "ravi", letters: "upper" },
      { name: "TOTAL AMOUNT", text: "Rs. 500/-", keep: "number" },
      { name: "S. No.", text: "7" },
    ),
  ).toEqual({ NAME: "RAVI", "TOTAL AMOUNT": "500", "S. No.": "7" });
});

test("needs a name of its own for each value", () => {
  const text = "a";
  expect(problemsWith({ name: "Bill", text }, { name: "bill ", text })).toEqual(
    ["values.1.name: Another value has this name. Give each its own"],
  );
  expect(problemsWith({ name: " ", text })).toEqual([
    "values.0.name: Name each value",
  ]);
  expect(problemsWith({ name: "a>b", text })).toEqual([
    "values.0.name: A name cannot have < or >",
  ]);
  expect(problemsWith()).toEqual(["values: Add at least one value"]);
});

test.each([
  [
    "RJ-14 ab_1234.",
    { letters: "upper", keep: "letters-digits" },
    "RJ14AB1234",
  ],
  ["S.P. office", { letters: "upper", noDots: true }, "SP OFFICE"],
  [" sp - office_", { noHyphens: true, noUnderscores: true }, "sp office"],
  ["a/b c(1)", { noSlashes: true, noSpaces: true, noCharacters: "()" }, "abc1"],
  ["राहुल 2", { keep: "letters" }, "राहुल"],
  ["98-76", { keep: "digits" }, "9876"],
  ["RAVI KUMAR", { letters: "words" }, "Ravi Kumar"],
  ["To: Asha@X.com!", { keep: "email", letters: "lower" }, "asha@x.com"],
  ["see https://a.b/c.", { keep: "link" }, "https://a.b/c"],
  ["31 January 2026", { keep: "date" }, "31/1/2026"],
  ["+91 98765 43210", { keep: "mobile" }, "9876543210"],
  // Replaced last, so that its space is not left out again.
  ["43, 44", { noSpaces: true, find: ",", replaceWith: ", " }, "43, 44"],
  ["Hello you", { most: 7 }, "Hello…"],
  ["a  b\n c", {}, "a b\n c"],
])("%j with %j becomes %j", async (text, how, result) => {
  expect(await make(text, how)).toBe(result);
});

describe("a value that does not fit", () => {
  const number = { keep: "number" };

  test("is kept exactly as it was written", async () => {
    expect(await make(" 1.5  lakh ", number)).toBe(" 1.5  lakh ");
    const vehicle = { keep: "letters-digits", mustBe: "whole-number" };
    expect(await make("RJ-14", vehicle)).toBe("RJ-14");
  });

  test("can be left empty, or get another text", async () => {
    const empty = { ...number, ifUnfit: "empty" };
    expect(await make("5k", empty)).toBe("");
    expect(await make("5k", { ...empty, ifEmpty: "0" })).toBe("0");
  });

  test("can stop the run, which says which value it was", async () => {
    const stop = { ifUnfit: "stop" };
    await expect(make("5k", { ...number, ...stop })).rejects.toThrow(
      "“x”: “5k” is not one clear number",
    );
    await expect(
      make("45000.5", { ...number, ...stop, mustBe: "whole-number" }),
    ).rejects.toThrow("“x”: “45000.5” is not a whole number");
    await expect(
      make("31/02/2026", { keep: "date", ...stop }),
    ).rejects.toBeInstanceOf(PermanentError);
  });

  test.each([
    ["whole-number", "12", "1.5"],
    ["number", "1.5", "a"],
    ["letters", "Ravi राहुल", "Ravi 2"],
    ["letters-digits", "A 1", "A-1"],
  ])("must be %s: %j does, %j does not", async (mustBe, good, bad) => {
    const how = { mustBe, ifUnfit: "empty" };
    expect(await make(good, how)).toBe(good);
    expect(await make(bad, how)).toBe("");
  });

  test("is never one that was left blank", async () => {
    const how = { keep: "number", mustBe: "number", ifUnfit: "stop" };
    expect(await make("  ", how)).toBe("");
    expect(await make("", { ...how, ifEmpty: "0" })).toBe("0");
  });
});

test("all values together stay within the limit", async () => {
  const text = "a".repeat(3_000_000);
  await expect(
    format({ name: "one", text }, { name: "two", text }),
  ).rejects.toThrow("The texts would be longer than");
  const grows = { find: "a", replaceWith: "a".repeat(1000) };
  await expect(make(text, grows)).rejects.toBeInstanceOf(PermanentError);
});
