import { expect, test } from "vitest";
import {
  compareDates,
  monthDeletedFrom,
  monthName,
  readDate,
  readMoment,
} from ".";

test.each([
  ["2027-01-31 09:30", "Asia/Kolkata", "2027-01-31T04:00:00.000Z"],
  ["2027-01-31", "Asia/Kolkata", "2027-01-30T18:30:00.000Z"],
  ["2027-01-31T09:30:15.250", "America/New_York", "2027-01-31T14:30:15.000Z"],
  ["2027-07-01 09:30", "America/New_York", "2027-07-01T13:30:00.000Z"],
  ["31 Jan 2027", "Asia/Kolkata", "2027-01-30T18:30:00.000Z"],
  ["1st September, 2027", "UTC", "2027-09-01T00:00:00.000Z"],
  ["5-Sept-2027", "UTC", "2027-09-05T00:00:00.000Z"],
  ["May 3, 2027", "UTC", "2027-05-03T00:00:00.000Z"],
  // Google Sheets shows an hour without a 0.
  ["2027-01-31 9:30:00", "UTC", "2027-01-31T09:30:00.000Z"],
  ["31 Jan 2027 09:30", "UTC", "2027-01-31T09:30:00.000Z"],
  ["Jan 31, 2027 9:30", "Asia/Kolkata", "2027-01-31T04:00:00.000Z"],
  ["2027-1-5", "UTC", "2027-01-05T00:00:00.000Z"],
  ["2027/01/31", "UTC", "2027-01-31T00:00:00.000Z"],
  // Another zone does not matter to a time that names its own.
  ["2027-01-31T09:30:00Z", "Asia/Kolkata", "2027-01-31T09:30:00.000Z"],
  [" 2027-01-31 09:30 +05:30 ", "UTC", "2027-01-31T04:00:00.000Z"],
  ["2027-01-31T09:30-0300", "UTC", "2027-01-31T12:30:00.000Z"],
  // The clocks go from 02:00 to 03:00, and from 02:00 back to 01:00.
  ["2027-03-14 02:30", "America/New_York", "2027-03-14T07:30:00.000Z"],
  ["2027-11-07 01:30", "America/New_York", "2027-11-07T05:30:00.000Z"],
  ["2027-04-04 12:00", "Pacific/Auckland", "2027-04-04T00:00:00.000Z"],
])("reads %s in %s", (text, zone, expected) => {
  expect(readMoment(text, zone)?.toISOString()).toBe(expected);
});

test.each([
  "",
  "tomorrow",
  "31/01/2027",
  "31 Foo 2027",
  "30 Feb 2027",
  "Jan 2027",
  "2027-02-30",
  "2027-13-01",
  "2027-01-31 25:00",
  "2027-01/31",
  "09:30",
])("does not guess what “%s” means", (text) => {
  expect(readMoment(text, "UTC")).toBeNull();
});

test("two times are compared exactly, and anything else by its day", () => {
  const compare = (a: string, b: string) => {
    const [first, second] = [a, b].map((text) =>
      readDate(text, "Asia/Kolkata", new Date()),
    );
    return first && second ? Math.sign(compareDates(first, second)) : null;
  };
  expect(compare("2027-01-31 09:00", "2027-01-31 10:00")).toBe(-1);
  expect(compare("2027-01-31 09:00", "2027-01-31T03:30:00Z")).toBe(0);
  expect(compare("2027-01-31 09:00", "31 Jan 2027")).toBe(0);
  expect(compare("2027-01-31", "30 Jan 2027")).toBe(1);
  // In India it is the 31st already.
  expect(compare("2027-01-30T20:00:00Z", "2027-01-31")).toBe(0);
  expect(compare("soon", "2027-01-31")).toBeNull();
  expect(compare("2027-01-31", "31/01/2027")).toBeNull();
});

test("a day counted from today follows the calendar of the zone", () => {
  const now = new Date("2027-02-28T20:00:00Z");
  const day = (text: string, zone = "Asia/Kolkata") => {
    const date = readDate(text, zone, now);
    return date && new Date(date.day).toISOString().slice(0, 10);
  };
  expect(day("today")).toBe("2027-03-01");
  expect(day("today", "UTC")).toBe("2027-02-28");
  expect(day(" Tomorrow ")).toBe("2027-03-02");
  expect(day("yesterday")).toBe("2027-02-28");
  expect(day("7 days ago")).toBe("2027-02-22");
  expect(day("1 day ago")).toBe("2027-02-28");
  expect(day("in 3 days")).toBe("2027-03-04");
  expect(day("2027-01-31")).toBe("2027-01-31");
  expect(day("next week")).toBeNull();
  expect(day("")).toBeNull();
});

test("a month is deleted once the one after it is over", () => {
  expect(monthName("2026-12")).toBe("December 2026");
  expect(monthDeletedFrom("2026-11")).toBe("1 January 2027");
  expect(monthDeletedFrom("2026-12")).toBe("1 February 2027");
});
