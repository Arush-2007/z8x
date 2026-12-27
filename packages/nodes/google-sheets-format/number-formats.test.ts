import { expect, test } from "vitest";
import formatSheet from ".";
import { asShown } from "./number-formats";

test.each([
  ["rupees", 169614.25, "₹ 1,69,614"],
  ["rupees-paise", 169614.25, "₹ 1,69,614.25"],
  ["rupees-paise", 0, "₹ 0.00"],
  ["unit", 45000, "45,000 km"],
  ["rupees", 12345678, "₹ 1,23,45,678"],
  ["rupees", -500, "-₹ 500"],
] as const)("%s shows %d as %s", (showAs, number, text) => {
  expect(asShown({ showAs, unit: "km" }, number)).toBe(text);
});

test("an example can be tried before the columns are chosen", () => {
  const tryIt = (example: string, item = {}) =>
    formatSheet.tryIt?.numberFormats?.({ item, example, timeZone: "UTC" });
  expect(tryIt("1,69,614", { columns: [] })).toEqual({ text: "₹ 1,69,614" });
  expect(tryIt("43 and 44")).toEqual({
    text: "43 and 44",
    note: "A word stays as it is.",
  });
  expect(tryIt(" ")).toBeNull();
});
