import { limits } from "@z8x/core/limits";

/** Days are written as `2026-12-24`, on the calendar of the workspace. */
export interface Period {
  from: string;
  to: string;
  /** The choice that it was made with. Null for days that somebody typed. */
  choice: PeriodChoice | null;
}

const MONTHS = { "3m": 3, "6m": 6, "12m": 12 };

export const PERIOD_NAMES = {
  today: "Today",
  yesterday: "Yesterday",
  "7d": "Last 7 days",
  "30d": "Last 30 days",
  month: "This month",
  "last-month": "Last month",
  "3m": "Last 3 months",
  "6m": "Last 6 months",
  "12m": "Last 12 months",
};
export type PeriodChoice = keyof typeof PERIOD_NAMES;
export const PERIOD_CHOICES = Object.keys(PERIOD_NAMES) as PeriodChoice[];
const USUAL: PeriodChoice = "30d";

const DAY_MS = 86_400_000;
const asDate = (day: string) => new Date(`${day}T00:00:00Z`);
const asDay = (date: Date) => date.toISOString().slice(0, 10);

export const addDays = (day: string, days: number) =>
  asDay(new Date(asDate(day).getTime() + days * DAY_MS));

/** The first day of the month that comes so many months after that of the day. */
export function monthStart(day: string, months = 0): string {
  const date = asDate(day);
  return asDay(
    new Date(Date.UTC(date.getUTCFullYear(), date.getUTCMonth() + months, 1)),
  );
}

/** The same day so many months ago, or the last one of a shorter month. */
function monthsAgo(day: string, months: number): string {
  const start = monthStart(day, -months);
  const last = addDays(monthStart(start, 1), -1);
  return earlier(`${start.slice(0, 8)}${day.slice(8)}`, last);
}

export const todayIn = (timeZone: string, now = new Date()): string =>
  now.toLocaleDateString("en-CA", { timeZone });

/** The first day whose lines are still there. */
export const firstDay = (today: string) =>
  addDays(today, 1 - limits.daysHistoryIsKept);

/** Days as text compare like dates. */
const earlier = (...days: [string, string]) => days.sort()[0];
const later = (...days: [string, string]) => days.sort()[1];

/** How many days there are, with both ends. */
export const daysIn = ({ from, to }: Pick<Period, "from" | "to">) =>
  (asDate(to).getTime() - asDate(from).getTime()) / DAY_MS + 1;

export function periodOf(choice: PeriodChoice, today: string): Period {
  switch (choice) {
    case "today":
      return { choice, from: today, to: today };
    case "yesterday": {
      const day = addDays(today, -1);
      return { choice, from: day, to: day };
    }
    case "7d":
      return { choice, from: addDays(today, -6), to: today };
    case "30d":
      return { choice, from: addDays(today, -29), to: today };
    case "month":
      return { choice, from: monthStart(today), to: today };
    case "last-month":
      return {
        choice,
        from: monthStart(today, -1),
        to: addDays(monthStart(today), -1),
      };
    default: {
      const from = addDays(monthsAgo(today, MONTHS[choice]), 1);
      return { choice, from: later(from, firstDay(today)), to: today };
    }
  }
}

const isDay = (text: unknown): text is string =>
  typeof text === "string" &&
  /^\d{4}-\d\d-\d\d$/.test(text) &&
  !Number.isNaN(asDate(text).getTime()) &&
  asDay(asDate(text)) === text;

/**
 * The period that a dashboard opens with. That of a closed workflow opens with the
 * month of its last run, because later ones have nothing to show.
 */
export function usualPeriod(
  {
    closedAt,
    lastRunAt,
    timeZone,
  }: { closedAt: Date | null; lastRunAt: Date | null; timeZone: string },
  today: string,
): Period {
  const usual = periodOf(USUAL, today);
  if (!closedAt || !lastRunAt) return usual;
  const start = monthStart(todayIn(timeZone, lastRunAt));
  const end = addDays(monthStart(start, 1), -1);
  if (end < firstDay(today)) return usual;
  return {
    from: later(start, firstDay(today)),
    to: earlier(end, today),
    choice: null,
  };
}

/**
 * The period that an address asks for, or else the usual one. Days without history
 * are left out.
 */
export function readPeriod(
  { period, from, to }: Record<string, unknown>,
  today: string,
  usual = periodOf(USUAL, today),
): Period {
  if (isDay(from) && isDay(to) && from <= to) {
    const inside = (day: string) => later(firstDay(today), earlier(day, today));
    return { from: inside(from), to: inside(to), choice: null };
  }
  const choice = PERIOD_CHOICES.find((one) => one === period);
  return choice ? periodOf(choice, today) : usual;
}

/** What an address needs to ask for the period. */
export function periodQuery({
  from,
  to,
  choice,
}: Period): Record<string, string> {
  if (!choice) return { from, to };
  return { period: choice };
}

const DAY = { day: "numeric", month: "short", timeZone: "UTC" } as const;

/** Such as “24 Dec”. The year stands there only if it is not that of today. */
export const dayName = (day: string, today: string) =>
  asDate(day).toLocaleDateString("en-GB", {
    ...DAY,
    ...(day.slice(0, 4) !== today.slice(0, 4) && { year: "numeric" }),
  });

/** Such as “25 Nov – 24 Dec”. */
export const daysName = ({ from, to }: Period, today: string) =>
  from === to
    ? dayName(from, today)
    : `${dayName(from, today)} – ${dayName(to, today)}`;

/** Such as “Last 30 days”, “November” or “25 Nov – 3 Dec”. */
export function periodName(period: Period, today: string): string {
  const { from, to, choice } = period;
  if (choice) return PERIOD_NAMES[choice];
  const isMonth =
    from === monthStart(from) && to === addDays(monthStart(from, 1), -1);
  return isMonth ? monthName(from, today) : daysName(period, today);
}

const monthName = (day: string, today: string) =>
  asDate(day).toLocaleDateString("en-GB", {
    month: "long",
    timeZone: "UTC",
    ...(day.slice(0, 4) !== today.slice(0, 4) && { year: "numeric" }),
  });

/** Such as “24 Dec at 08:22”, on the clock of the workspace. */
export function momentName(date: Date, timeZone: string): string {
  const time = date.toLocaleTimeString("en-GB", {
    hour: "2-digit",
    minute: "2-digit",
    timeZone,
  });
  return `${dayName(todayIn(timeZone, date), todayIn(timeZone))} at ${time}`;
}

// ----------------------------------------------------------------- The chart

export type ChartUnit = "hour" | "day" | "week" | "month";

export const CHART_TITLES: Record<ChartUnit, string> = {
  hour: "Runs by hour",
  day: "Daily runs",
  week: "Weekly runs",
  month: "Monthly runs",
};

const LONGEST_BY_DAY = 45;
const LONGEST_BY_WEEK = 180;

export function unitOf(period: Period): ChartUnit {
  const days = daysIn(period);
  if (days === 1) return "hour";
  if (days <= LONGEST_BY_DAY) return "day";
  return days <= LONGEST_BY_WEEK ? "week" : "month";
}

export interface ChartSlot {
  /** As in `RunCounts`: when it begins on the clock of the workspace. */
  at: string;
  /** Under its bar, such as “24 Dec”. */
  label: string;
  /** All of it, such as “21 Dec – 27 Dec”. */
  name: string;
}

/** Every bar of the chart, also those without runs. */
export function chartSlots(period: Period, today: string): ChartSlot[] {
  const { from, to } = period;
  switch (unitOf(period)) {
    case "hour":
      return Array.from({ length: 24 }, (_, hour) => {
        const time = (one: number) => `${String(one).padStart(2, "0")}:00`;
        return {
          at: `${from}T${time(hour)}`,
          label: time(hour),
          name: `${time(hour)} – ${time((hour + 1) % 24)}`,
        };
      });
    case "day":
      return Array.from({ length: daysIn(period) }, (_, index) => {
        const day = addDays(from, index);
        const label = dayName(day, today);
        return { at: `${day}T00:00`, label, name: label };
      });
    case "week": {
      // Monday, as Postgres counts.
      const monday = addDays(from, -((asDate(from).getUTCDay() + 6) % 7));
      const weeks = Math.ceil(daysIn({ from: monday, to }) / 7);
      return Array.from({ length: weeks }, (_, index) => {
        const start = addDays(monday, index * 7);
        const end = addDays(start, 6);
        const shown = {
          from: later(start, from),
          to: earlier(end, to),
          choice: null,
        };
        return {
          at: `${start}T00:00`,
          label: dayName(shown.from, today),
          name: daysName(shown, today),
        };
      });
    }
    case "month": {
      const slots: ChartSlot[] = [];
      for (let day = monthStart(from); day <= to; day = monthStart(day, 1)) {
        const month = (style: "short" | "long") =>
          asDate(day).toLocaleDateString("en-GB", {
            month: style,
            timeZone: "UTC",
            ...(style === "long" && { year: "numeric" }),
          });
        slots.push({
          at: `${day}T00:00`,
          label: month("short"),
          name: month("long"),
        });
      }
      return slots;
    }
  }
}
