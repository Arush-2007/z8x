import { columnsInFormula } from "@z8x/core/columns";
import { expect, test } from "vitest";
import { formulaOf, withCells } from "./formulas";

const COLUMNS = ["Name", "Total", "Due"];
const ask = (operator: string, compareTo = "", more: object = {}) =>
  formulaOf(
    {
      column: "due",
      operator,
      compareTo,
      ignoreCase: false,
      asNumbers: false,
      ignoreCharacters: "",
      ...more,
    } as Parameters<typeof formulaOf>[0],
    COLUMNS,
  );

/**
 * No test can calculate these. Each kind was tried in a real Google Sheet, with
 * the same values as `ask` in `core/compare`, also in cells that show ₹, km or %.
 * Try it there again after a change.
 */
const text =
  "IF(AND(ISNUMBER($C2),NOT(ISDATE($C2))),TO_TEXT(TO_PURE_NUMBER($C2)),TO_TEXT($C2))";
const number = String.raw`IF(ISNUMBER($C2),$C2,VALUE(REGEXEXTRACT(TRIM(TO_TEXT($C2)),"^[+-]?\d*\.?\d+$")))`;
const day = "IF(ISDATE($C2),INT($C2),DATEVALUE(TO_TEXT($C2)))";

test.each([
  [ask("equals", 'the "last"'), `EXACT(${text},"the ""last""")`],
  [
    ask("not_equals", "Paid", { ignoreCase: true }),
    `NOT(EXACT(LOWER(${text}),LOWER("Paid")))`,
  ],
  [
    ask("equals", "0001", { asNumbers: true }),
    `OR(IFERROR(${number}=1,FALSE),EXACT(${text},"0001"))`,
  ],
  [
    ask("contains", "1-2", { ignoreCharacters: "-" }),
    `ISNUMBER(FIND(SUBSTITUTE("1-2","-",""),SUBSTITUTE(${text},"-","")))`,
  ],
  [ask("greater_than", "0"), `IFERROR(${number}>0,FALSE)`],
  [ask("less_than", "-1.50"), `IFERROR(${number}<-1.5,FALSE)`],
  [ask("before", "31 Jan 2027"), `IFERROR(${day}<DATE(2027,1,31),FALSE)`],
  [ask("after", "7 days ago"), `IFERROR(${day}>TODAY()-7,FALSE)`],
  [ask("before", "Tomorrow"), `IFERROR(${day}<TODAY()+1,FALSE)`],
  [ask("is_empty"), String.raw`REGEXMATCH(TRIM(${text}),"^(\[\])?$")`],
  [
    ask("has_word", "intern, a.b"),
    String.raw`REGEXMATCH(TRIM(${text}),"(?i)(^|[^a-z0-9\x{00C0}-\x{1FFF}\x{2C00}-\x{10FFFF}])(intern|a\.b)($|[^a-z0-9\x{00C0}-\x{1FFF}\x{2C00}-\x{10FFFF}])")`,
  ],
])("%s", (formula, expected) => expect(formula).toBe(expected));

test("a formula may name columns, but not inside a text", () => {
  const formula = ' =AND([Total]-[ due ]<=0, "[Name]" <> [name]) ';
  expect(columnsInFormula(formula)).toEqual(["Total", " due ", "name"]);
  expect(withCells(formula, COLUMNS)).toBe('AND($B2-$C2<=0, "[Name]" <> $A2)');
  expect(withCells("SUM($B2:$C2) > 5", COLUMNS)).toBe("SUM($B2:$C2) > 5");
  expect(() => withCells("[Phone] > 1", COLUMNS)).toThrow("“Phone”");
});
