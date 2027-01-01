import { expect, test } from "vitest";
import { textOf } from "./table";

test.each([
  [5000, "5000"],
  [0.18, "0.18"],
  [30.299999999999997, "30.3"],
  [9876543210, "9876543210"],
  [true, "TRUE"],
  ["0042", "0042"],
  ["31/1/2026", "31/1/2026"],
  [null, ""],
  [undefined, ""],
])("%j in a cell is the text %j", (value, text) => {
  expect(textOf(value)).toBe(text);
});
