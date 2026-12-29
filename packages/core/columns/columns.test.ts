import { expect, test } from "vitest";
import { columnsOf, findColumn, letterOf, renamesBetween } from "./index";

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

test("a column is renamed only when all others stay where they are", () => {
  const before = ["Name", "Phone no.", "Status"];
  const renames = (...now: string[]) => [...renamesBetween(before, now)];
  expect(renames("Name", "Mobile", "Status")).toEqual([
    ["Phone no.", "Mobile"],
  ]);
  expect(renames("Name", "Mobile", "State", "City")).toEqual([
    ["Phone no.", "Mobile"],
    ["Status", "State"],
  ]);
  expect(renames(...before)).toEqual([]);
  // Added at the end, put in between, taken out, and in another order.
  expect(renames(...before, "City")).toEqual([]);
  expect(renames("Name", "City", "Phone no.", "Status")).toEqual([]);
  expect(renames("Name", "Status")).toEqual([]);
  expect(renames("Name", "Status", "Phone no.")).toEqual([]);
  // It may be another table.
  expect(renames("No.", "Amount", "Paid")).toEqual([]);
});
