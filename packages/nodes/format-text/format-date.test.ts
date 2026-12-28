import { expect, test } from "vitest";
import { formatDate } from "./format-date";

const format = (
  text: string,
  dateOrder: "day-first" | "month-first" = "day-first",
) => formatDate({ text, dateFormat: "yyyy-mm-dd", dateOrder }, "Asia/Kolkata");

test.each([
  "31/01/2026 10:30",
  "31/01/2026, 10:30",
  "31/01/2026,10:30:15",
  "31/01/2026 10:30 AM",
  "31/01/2026 5:04 pm",
  "31/01/2026, 5:04:32\u202fPM",
  "31/01/2026 12:00am",
  "31/01/2026 5 p.m.",
  "31 Jan 2026, 10:30",
  "31 Jan 2026 10:30 AM",
  "31 January 2026, 11:59 PM",
  "31January2026 5:04 PM",
  "Jan 31, 2026, 5:04 PM",
  "2026-01-31, 10:30",
  "2026-01-31 5:04 PM",
])("leaves the time out of “%s”", (text) => {
  expect(format(text)).toBe("2026-01-31");
});

test.each(["1/31/2026 5:04:32 PM", "1/31/2026, 17:04", "1/31/2026 17:04:32"])(
  "leaves the time out of “%s”, whose month comes first",
  (text) => {
    expect(format(text, "month-first")).toBe("2026-01-31");
  },
);

test("a time in another zone can be on the next day here", () => {
  expect(format("2026-01-30T20:00:00Z")).toBe("2026-01-31");
  expect(format("2026-01-30, 20:00Z")).toBe("2026-01-31");
});

test.each([
  "5:04 PM",
  "31/01/2026 17:04 PM",
  "31/01/2026 5:99 PM",
  "31/01/2026, 25:00",
  "30/02/2026 5:04 PM",
  "31/01/2026 PM",
  "31/01/2026, maybe",
])("“%s” is no date", (text) => {
  expect(format(text)).toBeNull();
});
