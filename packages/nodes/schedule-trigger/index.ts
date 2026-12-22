import { defineNode, z } from "@z8x/core/node-format";

/**
 * Starts at set times. This checks only the shape of the cron text. Publishing
 * refuses one that cannot be read.
 */
export default defineNode({
  type: "schedule-trigger",
  version: 1,
  name: "Schedule",
  input: z.object({
    cron: z
      .string("Choose when this runs")
      .trim()
      .regex(
        /^\S+(\s+\S+){4}$/,
        "A schedule has five parts: minute, hour, day, month and weekday, such as 0 9 * * 1",
      ),
    /** Empty means the workspace's own time zone. */
    timeZone: z
      .string()
      .refine(
        (zone) => zone === "" || isTimeZone(zone),
        "Choose a time zone from the list, such as Asia/Kolkata",
      )
      .default(""),
  }),
  /** When it was due, in UTC, such as `2027-01-04T03:30:00.000Z`. */
  output: z.object({ time: z.string() }),
  start: {
    kind: "schedule",
    schedule: ({ cron, timeZone }) =>
      timeZone === "" ? { cron } : { cron, timeZone },
  },
});

function isTimeZone(name: string): boolean {
  try {
    new Intl.DateTimeFormat("en", { timeZone: name });
    return true;
  } catch {
    return false;
  }
}
