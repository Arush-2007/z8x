import { describe, expect, test } from "vitest";
import {
  buildCron,
  cronToPreset,
  type SchedulePreset,
} from "./schedule-presets";

describe("buildCron", () => {
  test("builds hourly / daily / weekly crons", () => {
    expect(buildCron({ kind: "hourly", minute: 30 })).toBe("30 * * * *");
    expect(buildCron({ kind: "daily", hour: 9, minute: 0 })).toBe("0 9 * * *");
    expect(
      buildCron({ kind: "weekly", weekday: 1, hour: 17, minute: 45 }),
    ).toBe("45 17 * * 1");
  });

  test("clamps out-of-range values into valid cron fields", () => {
    expect(buildCron({ kind: "daily", hour: 99, minute: -5 })).toBe(
      "0 23 * * *",
    );
    expect(buildCron({ kind: "weekly", weekday: 9, hour: 0, minute: 0 })).toBe(
      "0 0 * * 6",
    );
  });

  test("passes custom crons through trimmed", () => {
    expect(buildCron({ kind: "custom", cron: "  */10 * * * *  " })).toBe(
      "*/10 * * * *",
    );
  });
});

describe("cronToPreset round-trips buildCron output", () => {
  const cases: SchedulePreset[] = [
    { kind: "hourly", minute: 0 },
    { kind: "hourly", minute: 30 },
    { kind: "daily", hour: 9, minute: 0 },
    { kind: "weekly", weekday: 1, hour: 17, minute: 45 },
  ];

  for (const preset of cases) {
    test(`${JSON.stringify(preset)}`, () => {
      expect(cronToPreset(buildCron(preset))).toEqual(preset);
    });
  }

  test("falls back to custom for hand-written advanced crons", () => {
    expect(cronToPreset("*/10 9-17 * * 1-5")).toEqual({
      kind: "custom",
      cron: "*/10 9-17 * * 1-5",
    });
  });
});

test.each(["99 9 * * *", "0 9 * * 7", "* * * * *", "0 * * * 1", "0 9"])(
  "%s stays as it was written",
  (cron) => {
    expect(cronToPreset(cron)).toEqual({ kind: "custom", cron });
  },
);
