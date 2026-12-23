import { expect, test } from "vitest";
import { columnsOf, findColumn, letterOf } from "./index";

test("every column can be reached by a name of its own", () => {
  expect(columnsOf([" Name ", "", "Name", 2026, null, ""])).toEqual([
    "Name",
    "Column B",
    "Name (2)",
    "2026",
  ]);
  expect(columnsOf([])).toEqual([]);
});

test("a column is found whatever its capitals", () => {
  expect(findColumn(["status", "Status"], "Status")).toBe(1);
  expect(findColumn(["Phone no."], " PHONE NO.")).toBe(0);
  expect(findColumn(["Phone no."], "Phone")).toBe(-1);
});

test("columns are counted as a spreadsheet does", () => {
  expect([0, 25, 26, 701, 702].map(letterOf)).toEqual([
    "A",
    "Z",
    "AA",
    "ZZ",
    "AAA",
  ]);
});
