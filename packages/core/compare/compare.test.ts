import { describe, expect, test, vi } from "vitest";
import { ask, type Comparison, comparison, matches } from "./index";

const is = (
  value: string,
  operator: Comparison["operator"],
  compareTo = "",
  options: Partial<Comparison> = {},
) =>
  matches(
    comparison.parse({ value, operator, compareTo, ...options }),
    "Asia/Kolkata",
    new Date("2027-01-10T06:00:00Z"),
  );

describe("larger and smaller", () => {
  test("compares numbers, not letters", () => {
    expect(is("10", "greater_than", "9")).toBe(true);
    expect(is(" 7 ", "greater_than", " 5 ")).toBe(true);
    expect(is("9", "less_than", "10")).toBe(true);
    expect(is("5", "less_than", "5")).toBe(false);
  });

  test("a missing value is not 0, and other text has no order", () => {
    expect(is("", "less_than", "2")).toBe(false);
    expect(is("", "greater_than", "-1")).toBe(false);
    expect(is("5", "greater_than", "")).toBe(false);
    expect(is("abc", "greater_than", "1")).toBe(false);
    expect(is("1", "less_than", "abc")).toBe(false);
  });

  test("money can be compared once its signs are ignored", () => {
    const options = { ignoreCharacters: "₹," };
    expect(is("₹18,400.00", "greater_than", "₹13,500.00")).toBe(false);
    expect(is("₹18,400.00", "greater_than", "₹13,500.00", options)).toBe(true);
    expect(is("N/A", "greater_than", "5", options)).toBe(false);
  });

  test("ignoring characters never changes the number", () => {
    expect(is("-5", "less_than", "3", { ignoreCharacters: "- " })).toBe(true);
    expect(is("18.5", "greater_than", "100", { ignoreCharacters: "." })).toBe(
      false,
    );
  });
});

describe("contains", () => {
  test("finds a part of the text", () => {
    expect(is("hello world", "contains", "world")).toBe(true);
    expect(is("hello", "not_contains", "world")).toBe(true);
  });

  test("nothing contains an empty text", () => {
    expect(is("hello", "contains", "")).toBe(false);
    expect(is("hello", "not_contains", "")).toBe(true);
    expect(is("a-b", "contains", "-", { ignoreCharacters: "-" })).toBe(false);
  });
});

describe("equals", () => {
  test("is exact unless asked otherwise", () => {
    expect(is("RJ", "equals", "rj")).toBe(false);
    expect(is("0001", "equals", "1")).toBe(false);
    expect(is("", "equals", "")).toBe(true);
    expect(is("RJ", "equals", "rj", { ignoreCase: true })).toBe(true);
    expect(is("RJ", "not_equals", "rj", { ignoreCase: true })).toBe(false);
    expect(
      is("RJ-09 AB 1234", "equals", "rj09ab1234", {
        ignoreCharacters: "- ",
        ignoreCase: true,
      }),
    ).toBe(true);
  });

  test("as numbers, long ids stay exact", () => {
    const options = { asNumbers: true };
    expect(is("0001", "equals", "1", options)).toBe(true);
    expect(is("1.0", "equals", "1", options)).toBe(true);
    expect(is("0001", "not_equals", "2", options)).toBe(true);
    expect(
      is("12345678901234567", "equals", "12345678901234568", options),
    ).toBe(false);
    expect(
      is("0012345678901234567", "equals", "12345678901234567", options),
    ).toBe(true);
    expect(
      is("₹0.00", "equals", "0", { ...options, ignoreCharacters: "₹" }),
    ).toBe(true);
  });

  test("as numbers, other text is compared as text", () => {
    const options = { asNumbers: true, ignoreCase: true };
    expect(is("RJ", "equals", "rj", options)).toBe(true);
    expect(is("abc", "equals", "1", options)).toBe(false);
    expect(is("", "equals", "0", options)).toBe(false);
  });
});

test("spaces and an empty list count as empty", () => {
  for (const value of ["", "  ", "[]"]) {
    expect(is(value, "is_empty")).toBe(true);
    expect(is(value, "is_not_empty")).toBe(false);
  }
  expect(is("0", "is_empty")).toBe(false);
});

describe("words", () => {
  const interns = "intern, internship,trainee";

  test("finds whole words only, whatever their letters", () => {
    expect(is("Software Engineering Intern", "has_word", interns)).toBe(true);
    expect(is("[Summer INTERNSHIP 2027]", "has_word", interns)).toBe(true);
    expect(is("Graduate-Trainee/Ops", "has_word", interns)).toBe(true);
    expect(is("Head of International Sales", "has_word", interns)).toBe(false);
    expect(is("Internal Audit Manager", "has_word", interns)).toBe(false);
    expect(is("Inde", "has_word", "ind")).toBe(false);
    expect(is("प्रशिक्षुओं", "has_word", "प्रशिक्षु")).toBe(false);
  });

  test("a word may be several, or hold signs", () => {
    expect(is("Data  Science Intern", "has_word", "data science")).toBe(true);
    expect(is("C++ developer", "has_word", "c++")).toBe(true);
    expect(is("Any text", "has_word", ".*")).toBe(false);
  });

  test("a letter that was typed in another way is the same", () => {
    const one = "stage d'été";
    expect(is(one.normalize("NFD"), "has_word", "été")).toBe(true);
    expect(is(one, "has_word", "été".normalize("NFD"))).toBe(true);
  });

  test("nothing has an empty word", () => {
    expect(is("hello", "has_word", "")).toBe(false);
    expect(is("hello", "has_word", " , ")).toBe(false);
  });
});

describe("dates", () => {
  test("counts days from today, and today is neither before nor after", () => {
    expect(is("2027-01-02", "before", "7 days ago")).toBe(true);
    expect(is("2027-01-03", "before", "7 days ago")).toBe(false);
    expect(is("12 Jan 2027", "before", "in 3 days")).toBe(true);
    expect(is("2027-01-10 23:00", "after", "today")).toBe(false);
    expect(is("2027-01-11", "after", "today")).toBe(true);
    expect(is("today", "after", "2027-01-09")).toBe(true);
    expect(is("2027-01-11", "before", "in 5000000 days")).toBe(true);
  });

  test("an empty date is neither before nor after", () => {
    expect(is("", "before", "today")).toBe(false);
    expect(is(" ", "after", "today")).toBe(false);
    expect(is("2027-01-01", "before", "")).toBe(false);
  });

  test("a date that cannot be read is an error and not a no", () => {
    expect(() => is("03/01/2027", "before", "today")).toThrow(
      "“03/01/2027” is not a date that can be read",
    );
    expect(() => is("2027-01-03", "after", "next week")).toThrow("“next week”");
  });

  test("a question about many values reads what it compares with once", () => {
    const formatter = vi.spyOn(Intl, "DateTimeFormat");
    const clock = vi.spyOn(Intl.DateTimeFormat.prototype, "formatToParts");
    const isBefore = ask(
      comparison.parse({ value: "", operator: "before", compareTo: "today" }),
      "Asia/Colombo",
    );
    for (let day = 0; day < 1000; day++) isBefore("2027-01-01");
    expect(formatter.mock.calls.length).toBeLessThanOrEqual(1);
    expect(clock.mock.calls.length).toBeLessThanOrEqual(1);
    vi.restoreAllMocks();
  });
});
