import { expect, test } from "vitest";
import { copyBaseName, nextCopyName } from "./workflows";

test("a copy is numbered from the name of the original", () => {
  expect(copyBaseName("Unpaid bills.2")).toBe("Unpaid bills");
  expect(copyBaseName("Unpaid bills.17")).toBe("Unpaid bills");
  expect(copyBaseName("Unpaid bills")).toBe("Unpaid bills");
  expect(copyBaseName("Unpaid bills 2")).toBe("Unpaid bills 2");
  // No copy ever gets these numbers, so a person typed them.
  expect(copyBaseName("Sheet 2.0")).toBe("Sheet 2.0");
  expect(copyBaseName("Release.1")).toBe("Release.1");
});

test.each([
  ["the first copy is 2", "Bills", ["Bills"], "Bills.2"],
  ["copies count up", "Bills", ["Bills", "Bills.2", "Bills.3"], "Bills.4"],
  ["a copy of a copy goes on", "Bills.2", ["Bills", "Bills.2"], "Bills.3"],
  ["a gap is not filled", "Bills", ["Bills", "Bills.3"], "Bills.4"],
  ["10 comes after 9", "Bills", ["Bills.9", "Bills.10"], "Bills.11"],
  [
    "other names do not count",
    "Bills",
    ["Bills v2.5", "Bills extra.2", "Bills.two", "Bill.8"],
    "Bills.2",
  ],
  ["a shorter name counts by itself", "Bill", ["Bills.4"], "Bill.2"],
])("%s", (_what, name, existing, expected) => {
  expect(nextCopyName(name, existing)).toBe(expected);
});
