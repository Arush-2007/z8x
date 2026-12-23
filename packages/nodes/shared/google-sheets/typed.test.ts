import { expect, test } from "vitest";
import { startOf } from "./places";
import { asTyped } from "./typed";

test.for([
  // As if somebody typed it.
  ["500", "500"],
  ["-5.5", "-5.5"],
  ["-10%", "-10%"],
  ["2026-01-31", "2026-01-31"],
  ["31/01/2026", "31/01/2026"],
  ["0.5", "0.5"],
  ["₹1,000", "₹1,000"],
  ["", ""],
  // Never a formula.
  ["=A1", "'=A1"],
  ["+91 98", "'+91 98"],
  ["-A1", "'-A1"],
  ["-1+HYPERLINK(1)", "'-1+HYPERLINK(1)"],
  ["@now", "'@now"],
  ["'quoted", "''quoted"],
  // Never damaged.
  [" 0009 ", "'0009"],
  ["1234567890123456", "'1234567890123456"],
  ["12E4", "'12E4"],
  ["10-12", "'10-12"],
])("%s is written as %s", ([value = "", written]) => {
  expect(asTyped(value)).toBe(written);
});

test("reads where a range begins", () => {
  expect(startOf("'Asha''s! leads'!B12:D13")).toEqual({
    title: "Asha's! leads",
    column: 1,
    row: 12,
  });
  expect(startOf("Leads!AA1")).toMatchObject({ title: "Leads", column: 26 });
  expect(startOf("")).toBeNull();
});
