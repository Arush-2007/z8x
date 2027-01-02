import { readMoment } from "@z8x/core/dates";
import { limits } from "@z8x/core/limits";
import { defineNode, PermanentError, shown, z } from "@z8x/core/node-format";

const MINUTE = 60_000;
const DAY = 24 * 60 * MINUTE;
const UNITS = { minutes: MINUTE, hours: 60 * MINUTE, days: DAY };
const most = limits.daysPerWait;

const input = z
  .object({
    mode: z
      .enum(["for", "until"], "Choose how to wait")
      .default("for")
      .meta(
        shown({
          title: "Wait",
          field: {
            kind: "choice",
            names: { for: "For some time", until: "Until a date" },
          },
        }),
      ),
    amount: z.coerce
      .number("Write how long to wait as a number")
      .positive("Write how long to wait as a number above 0")
      .default(1)
      .meta(
        shown({
          title: "How long",
          field: {
            kind: "number",
            showWhen: { setting: "mode", values: ["for"] },
          },
        }),
      ),
    unit: z
      .enum(["minutes", "hours", "days"], "Choose minutes, hours or days")
      .default("days")
      .meta(
        shown({
          title: "Unit",
          field: {
            kind: "choice",
            names: { minutes: "Minutes", hours: "Hours", days: "Days" },
            showWhen: { setting: "mode", values: ["for"] },
          },
        }),
      ),
    date: z
      .string("Write the date to wait for")
      .default("")
      .meta(
        shown({
          title: "Date and time",
          description:
            "Such as 2027-01-31 09:30. Without a time, it is the start of that day. A date that has passed does not wait.",
          field: {
            kind: "text",
            placeholder: "2027-01-31 09:30",
            showWhen: { setting: "mode", values: ["until"] },
          },
        }),
      ),
    /** Empty means the workspace's own time zone. */
    timeZone: z
      .string("Choose a time zone from the list")
      .refine(
        (zone) => zone === "" || isTimeZone(zone),
        "Choose a time zone from the list, such as Asia/Kolkata",
      )
      .default("")
      .meta(
        shown({
          title: "Timezone",
          description: "The workspace's own, unless you choose another.",
          field: {
            kind: "time-zone",
            showWhen: { setting: "mode", values: ["until"] },
          },
        }),
      ),
  })
  .refine(({ mode, date }) => mode === "for" || date.trim() !== "", {
    path: ["date"],
    error: "Write the date to wait for",
  })
  .refine(
    ({ mode, amount, unit }) =>
      mode === "until" || amount * UNITS[unit] <= most * DAY,
    { path: ["amount"], error: `A step can wait at most ${most} days` },
  )
  .describe(
    "Pause the run here, and go on later. Nothing is used up while it waits. Other paths of the run that are not done yet wait too. If several items arrive, all of them go on together at the latest of their times. To let each one wait on its own, put Split into Runs before this step.",
  );

/** Sleeps for some time, or until a date. */
export default defineNode({
  type: "wait",
  version: 1,
  name: "Wait",
  description: "Wait for minutes, hours or days, or until a date",
  icon: "hourglass",
  iconColour: "amber",
  input,
  output: z.object({
    time: z.string().meta(shown({ title: "When it went on (ISO)" })),
  }),
  dashboard: {
    about: "Wait",
    numbers: [
      { count: "done", one: "wait ended", many: "waits ended" },
      { count: "waiting", one: "waiting", many: "waiting" },
    ],
    lines: [{ label: "Waited", text: "waited {took}, until {ended}" }],
  },
  sideEffect: "none",
  run: ({ items, tools, resumed }) => {
    const now = new Date();
    const ends = items.map((item) => endOf(item.input, now, tools.timeZone));
    const latest = Math.max(
      ...ends.map((end) => (end instanceof Date ? end.getTime() : 0)),
    );
    if (!resumed && latest > now.getTime()) {
      return { outcome: "wait", until: new Date(latest) };
    }
    return {
      items: items.map((item, index) => {
        const end = ends[index];
        return end instanceof PermanentError
          ? item.fail(end)
          : item.output({ time: now.toISOString() });
      }),
    };
  },
});

/** An error for a date that cannot be read, so that the other items still wait. */
function endOf(
  { mode, amount, unit, date, timeZone }: z.infer<typeof input>,
  now: Date,
  ownTimeZone: string,
): Date | PermanentError {
  if (mode === "for") return new Date(now.getTime() + amount * UNITS[unit]);
  const end = readMoment(date, timeZone || ownTimeZone);
  if (!end) {
    return new PermanentError(
      `“${date.slice(0, 100)}” is not a date that can be read. Write it like 2027-01-31, 31 Jan 2027 or 2027-01-31 09:30`,
    );
  }
  if (end.getTime() - now.getTime() > most * DAY) {
    return new PermanentError(
      `“${date}” is too far away. A step can wait at most ${most} days`,
    );
  }
  return end;
}

function isTimeZone(name: string): boolean {
  try {
    new Intl.DateTimeFormat("en", { timeZone: name });
    return true;
  } catch {
    return false;
  }
}
