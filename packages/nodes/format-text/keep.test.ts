import { describe, expect, test } from "vitest";
import { mobileNumber, theNumber } from "./keep";

describe("the number", () => {
  test.each([
    ["500", "500"],
    ["₹ 500", "500"],
    ["₹500", "500"],
    ["Rs. 500", "500"],
    ["Rs.500/-", "500"],
    ["rupees 500", "500"],
    ["500 rs only", "500"],
    ["INR1,20,000.50", "120000.5"],
    ["₹1,69,614.00", "169614"],
    ["₹ 1,00,00,000", "10000000"],
    ["169,614", "169614"],
    ["0.50", "0.5"],
    ["0", "0"],
    ["00500", "500"],
    ["45000 km", "45000"],
    ["45000kms", "45000"],
    ["KM: 45,000", "45000"],
    ["KM - 45000", "45000"],
    ["KM-45000", "45000"],
    ["Total. 500, paid", "500"],
    ["-500", "-500"],
    ["- ₹ 500", "-500"],
    ["₹-500", "-500"],
    ["-0.00", "0"],
  ])("of %j is %s", (text, number) => {
    expect(theNumber(text)).toBe(number);
  });

  test.each([
    "",
    "five hundred",
    "1.5 lakh",
    "1.5lakhs",
    "2 Crore",
    "5k",
    "5 K",
    "5L",
    "2 hazaar",
    "10 thousand",
    "2000+500",
    "2000 + 500",
    "500-600",
    "43,44",
    "1,2,3",
    "45 000 km",
    "10.20.30",
    "31/01/2026",
    "10:30",
    ".5",
    "A500",
    "2nd",
    "5th floor",
    "balance -500",
    "Rs-500",
    "५००",
  ])("is not clear in %j", (text) => {
    expect(theNumber(text)).toBeNull();
  });

  test("a long one keeps every digit", () => {
    expect(theNumber("12345678901234567890.10")).toBe("12345678901234567890.1");
  });
});

describe("a mobile number", () => {
  test.each([
    "9876543210",
    "98765 43210",
    "098765-43210",
    "+91 98765 43210",
    "+91-(0)98765.43210",
    "919876543210",
    "0091 9876543210",
    "Ravi 9876543210",
  ])("is found in %j", (text) => {
    expect(mobileNumber(text)).toBe("9876543210");
  });

  test("may begin with 91 itself", () => {
    expect(mobileNumber("9198765432")).toBe("9198765432");
  });

  test.each([
    "",
    "987654321",
    "98765432101",
    "+91 98765 432",
    "+1 987 654 3210",
    "9876543210 / 9811122222",
  ])("is not in %j", (text) => {
    expect(mobileNumber(text)).toBeNull();
  });
});

test("a long text from a stranger does not hold up the worker", () => {
  const startedAt = performance.now();
  for (const part of ["1", "1,", "1,234", ".", " ", "-", "Rs", "a", "₹ "]) {
    const text = part.repeat(200_000);
    theNumber(text);
    theNumber(`${text}5${text}`);
    mobileNumber(text);
  }
  expect(performance.now() - startedAt).toBeLessThan(5_000);
});
