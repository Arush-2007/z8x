import { expect, test } from "vitest";
import {
  dayAfterKey,
  daysOfMonth,
  isDateValue,
  meaningOf,
  monthFrom,
  monthInWords,
  savedDate,
  shownDate,
} from "./date-text";

const now = new Date(2026, 11, 27, 12);

test("a date is typed day first, and saved so that every step reads it", () => {
  expect(savedDate("2/3/2027")).toBe("2027-03-02");
  expect(savedDate(" 24-12-2026 ")).toBe("2026-12-24");
  expect(savedDate("24.12.2026")).toBe("2026-12-24");
  // No such day, so it stays as it is and is refused.
  for (const wrong of ["31/02/2027", "12/31/2027", "24/12"]) {
    expect(savedDate(wrong)).toBe(wrong);
    expect(isDateValue(wrong)).toBe(false);
  }
  expect(savedDate("in 10 days")).toBe("in 10 days");
  expect(savedDate("31 Jan 2027")).toBe("31 Jan 2027");
});

test("the field shows the day, and words that somebody typed", () => {
  expect(shownDate("2027-03-02", now)).toBe("02/03/2027");
  expect(shownDate("today", now)).toBe("27/12/2026");
  expect(shownDate("7 days ago", now)).toBe("20/12/2026");
  expect(shownDate("in 3 days", now)).toBe("30/12/2026");
  for (const same of ["in 10 days", "31 Jan 2027", "2027-01-31 09:30", ""]) {
    expect(shownDate(same, now)).toBe(same);
  }
});

test("a line below says what the date means", () => {
  expect(meaningOf("2027-03-02", now)).toBe("Fixed date · 2 March 2027");
  expect(meaningOf("2027-01-31 09:30", now)).toBe(
    "Fixed date and time · 31 January 2027",
  );
  expect(meaningOf("In 10 days", now)).toContain("means 6 January 2027.");
  expect(meaningOf("7 days ago", now)).toContain("means 20 December 2026.");
  expect(meaningOf("@<FORM_1.day>@", now)).toContain("from this field");
  expect(meaningOf("soon", now)).toContain("Use DD/MM/YYYY");
});

test("a reference or a date that can be read is a date", () => {
  for (const date of ["@<FORM_1.day>@", "Tomorrow", "2027-01-31", "1 May 2027"])
    expect(isDateValue(date)).toBe(true);
  for (const none of ["", "@<FORM_1.da", "soon"])
    expect(isDateValue(none)).toBe(false);
});

test("a month starts on its own day of the week", () => {
  const december = monthFrom(Date.UTC(2026, 11, 27), 0);
  expect(monthInWords(december)).toBe("December 2026");
  // The 1st is a Tuesday.
  expect(daysOfMonth(december)).toMatchObject({ empty: 1 });
  expect(daysOfMonth(december).days).toHaveLength(31);
  const february = monthFrom(december, 2);
  expect(monthInWords(february)).toBe("February 2027");
  // The 1st is a Monday.
  expect(daysOfMonth(february)).toMatchObject({ empty: 0 });
  expect(daysOfMonth(february).days).toHaveLength(28);
  expect(dayAfterKey(december, "ArrowUp")).toBe(Date.UTC(2026, 10, 24));
  expect(dayAfterKey(december, "Enter")).toBeNull();
});
