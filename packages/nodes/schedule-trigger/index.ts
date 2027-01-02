import { defineNode, shown, z } from "@z8x/core/node-format";

/**
 * Starts at set times. This checks only the shape of the cron text. Publishing
 * refuses one that cannot be read.
 */
export default defineNode({
  type: "schedule-trigger",
  version: 1,
  name: "Schedule Trigger",
  description: "Runs the flow on a recurring schedule (hourly, daily, cron)",
  icon: "clock",
  iconColour: "amber",
  input: z
    .object({
      cron: z
        .string("Choose when this runs")
        .trim()
        .regex(
          /^\S+(\s+\S+){4}$/,
          "A schedule has five parts: minute, hour, day, month and weekday, such as 0 9 * * 1",
        )
        .meta(
          shown({
            title: "Cron expression",
            description:
              "Standard 5-field cron (minute hour day-of-month month day-of-week).",
            field: { kind: "schedule", placeholder: "*/15 9-17 * * 1-5" },
          }),
        ),
      /** Empty means the workspace's own time zone. */
      timeZone: z
        .string()
        .refine(
          (zone) => zone === "" || isTimeZone(zone),
          "Choose a time zone from the list, such as Asia/Kolkata",
        )
        .default("")
        .meta(
          shown({
            title: "Timezone",
            description: "The workspace's own, unless you choose another.",
            field: { kind: "time-zone" },
          }),
        ),
    })
    .describe("Run this workflow automatically on a recurring schedule."),
  /** When it was due, in UTC, such as `2027-01-04T03:30:00.000Z`. */
  output: z.object({
    time: z.string().meta(shown({ title: "Scheduled time (ISO)" })),
  }),
  dashboard: {
    about: "Schedule",
    lines: [
      { label: "Started", text: "started for the {time|clock} schedule" },
    ],
    output: { time: "value" },
    numbers: [
      { count: "done", one: "scheduled start", many: "scheduled starts" },
    ],
  },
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
