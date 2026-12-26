import { expect, test } from "vitest";
import {
  chartSlots,
  daysIn,
  daysName,
  PERIOD_CHOICES,
  type PeriodChoice,
  periodOf,
  periodQuery,
  readPeriod,
  todayIn,
  unitOf,
} from "./period";

const TODAY = "2026-12-24";

test.each<[PeriodChoice, string, string]>([
  ["today", "2026-12-24", "2026-12-24"],
  ["yesterday", "2026-12-23", "2026-12-23"],
  ["7d", "2026-12-18", "2026-12-24"],
  ["30d", "2026-11-25", "2026-12-24"],
  ["month", "2026-12-01", "2026-12-24"],
  ["last-month", "2026-11-01", "2026-11-30"],
  ["3m", "2026-09-25", "2026-12-24"],
  ["6m", "2026-06-25", "2026-12-24"],
  ["12m", "2025-12-25", "2026-12-24"],
])("%s goes from %s to %s", (choice, from, to) => {
  expect(periodOf(choice, TODAY)).toEqual({ choice, from, to });
});

test("a month ago is the last day of a shorter month", () => {
  expect(periodOf("3m", "2026-05-31").from).toBe("2026-03-01");
  expect(periodOf("last-month", "2026-03-31").to).toBe("2026-02-28");
});

test("today is that of the workspace", () => {
  const late = new Date("2026-12-24T20:00:00Z");
  expect(todayIn("Asia/Kolkata", late)).toBe("2026-12-25");
  expect(todayIn("UTC", late)).toBe("2026-12-24");
});

test("an address gives back the period it was made from", () => {
  for (const choice of PERIOD_CHOICES) {
    const period = periodOf(choice, TODAY);
    expect(readPeriod(periodQuery(period), TODAY)).toEqual(period);
  }
  const typed = { from: "2026-12-01", to: "2026-12-05", choice: null };
  expect(readPeriod(periodQuery(typed), TODAY)).toEqual(typed);
});

test("an address that nobody could have made gives the usual period", () => {
  const usual = periodOf("30d", TODAY);
  for (const asked of [
    {},
    { period: "99d" },
    { period: ["7d"] },
    { from: "2026-12-05" },
    { from: "2026-12-05", to: "2026-12-01" },
    { from: "2026-02-30", to: "2026-03-05" },
    { from: "yesterday", to: "today" },
  ]) {
    expect(readPeriod(asked, TODAY)).toEqual(usual);
  }
});

test("days without history are left out", () => {
  const { from, to } = readPeriod(
    { from: "2020-01-01", to: "2030-01-01" },
    TODAY,
  );
  expect(to).toBe(TODAY);
  expect(from > "2025-11-01").toBe(true);
});

test("the days say their year only if it is another one", () => {
  expect(daysName(periodOf("30d", TODAY), TODAY)).toBe("25 Nov – 24 Dec");
  expect(daysName(periodOf("today", TODAY), TODAY)).toBe("24 Dec");
  expect(daysName(periodOf("12m", TODAY), TODAY)).toBe("25 Dec 2025 – 24 Dec");
});

test("the chart has a bar for each hour, day, week or month", () => {
  const unit = (from: string, to: string) => unitOf({ from, to, choice: null });
  expect(unit("2026-12-24", "2026-12-24")).toBe("hour");
  expect(unit("2026-11-10", "2026-12-24")).toBe("day");
  expect(unit("2026-11-09", "2026-12-24")).toBe("week");
  expect(unit("2026-06-28", "2026-12-24")).toBe("week");
  expect(unit("2026-06-27", "2026-12-24")).toBe("month");

  for (const choice of PERIOD_CHOICES) {
    const slots = chartSlots(periodOf(choice, TODAY), TODAY);
    expect(new Set(slots.map(({ at }) => at)).size).toBe(slots.length);
    expect(slots.length).toBeGreaterThan(3);
  }
});

test("weeks begin on Monday, and the first and last show only their days", () => {
  const period = { from: "2026-10-01", to: "2026-12-24", choice: null };
  const slots = chartSlots(period, TODAY);
  expect(slots[0]).toEqual({
    at: "2026-09-28T00:00",
    label: "1 Oct",
    name: "1 Oct – 4 Oct",
  });
  expect(slots[1]?.name).toBe("5 Oct – 11 Oct");
  expect(slots.at(-1)?.name).toBe("21 Dec – 24 Dec");
  expect(daysIn(period)).toBe(85);
});
