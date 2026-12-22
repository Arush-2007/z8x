import { expect, test } from "vitest";
import { nextTime } from "./schedule";

const next = (cron: string, after: string, timeZone?: string) =>
  nextTime({ cron, timeZone }, "Asia/Kolkata", new Date(after)).toISOString();

test("a schedule follows the workspace's time zone, unless it names its own", () => {
  // 9:00 in India is 3:30 in UTC.
  expect(next("0 9 * * *", "2027-01-01T00:00:00Z")).toBe(
    "2027-01-01T03:30:00.000Z",
  );
  expect(next("0 9 * * *", "2027-01-01T00:00:00Z", "UTC")).toBe(
    "2027-01-01T09:00:00.000Z",
  );
});

test("the next time is after the given one, never the same", () => {
  expect(next("0 9 * * *", "2027-01-01T03:30:00Z")).toBe(
    "2027-01-02T03:30:00.000Z",
  );
});

test("an hour that the clocks skip still gives one time that day", () => {
  // In New York, 2:30 does not exist on 14 March 2027.
  expect(next("30 2 * * *", "2027-03-13T12:00:00Z", "America/New_York")).toBe(
    "2027-03-14T07:30:00.000Z",
  );
});

test.for([
  ["not a schedule at all", "UTC", ""],
  ["0 9 * *", "UTC", "five parts"],
  ["0 0 9 * * *", "UTC", "five parts"],
  ["99 9 * * *", "UTC", ""],
  ["0 0 31 2 *", "UTC", ""],
  ["0 9 * * *", "Mars/Base", "no time zone"],
  ["0 9 * * *", "", "no time zone"],
])("refuses “%s” in “%s”", ([cron = "", timeZone, message]) => {
  expect(() => next(cron, "2027-01-01T00:00:00Z", timeZone)).toThrow(message);
});
