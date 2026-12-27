import { type ReadDate, readDate } from "@z8x/core/dates";
import { hasReference } from "../picker/variable-field";

/**
 * A date that a person fills in. They read and type `24/12/2026`, day first. It is
 * saved as `2026-12-24`, because the steps read no date that is another day in
 * another country. Words such as `7 days ago` are saved as they are, and every
 * run works them out again.
 */

/** Days that move with the run, one click away. */
export const SHORTCUTS = [
  { title: "Today", value: "today" },
  { title: "7 days ago", value: "7 days ago" },
  { title: "In 3 days", value: "in 3 days" },
];

const DAY = 86_400_000;
const DAY_FIRST = /^(\d{1,2})([/.-])(\d{1,2})\2(\d{4})$/;
const YEAR_FIRST = /^\d{4}-\d{1,2}-\d{1,2}$/;
const MOVING = /^(today|tomorrow|yesterday|in\s)|\sago$/i;

/** By the clocks of this computer. A run uses those of the workspace. */
const read = (text: string, now: Date): ReadDate | null =>
  readDate(text, Intl.DateTimeFormat().resolvedOptions().timeZone, now);

/** The start of a day, written as if it were UTC, or null for any other text. */
export const dayOf = (saved: string, now = new Date()): number | null =>
  read(saved, now)?.day ?? null;

const inUtc = (day: number, options: Intl.DateTimeFormatOptions) =>
  new Date(day).toLocaleDateString("en-GB", { ...options, timeZone: "UTC" });

/** Such as `24/12/2026`. */
const inNumbers = (day: number) =>
  inUtc(day, { day: "2-digit", month: "2-digit", year: "numeric" });

/** Such as `24 December 2026`. */
export const inWords = (day: number): string =>
  inUtc(day, { day: "numeric", month: "long", year: "numeric" });

/** Such as `December 2026`. */
export const monthInWords = (day: number): string =>
  inUtc(day, { month: "long", year: "numeric" });

export const savedDay = (day: number): string =>
  new Date(day).toISOString().slice(0, 10);

/** What is saved for a text that somebody types. */
export function savedDate(typed: string): string {
  const [, day, , month, year] = DAY_FIRST.exec(typed.trim()) ?? [];
  const start = year && dayOf(`${year}-${month}-${day}`);
  return typeof start === "number" ? savedDay(start) : typed;
}

/** What the field shows for a saved date. */
export function shownDate(saved: string, now = new Date()): string {
  const day = dayOf(saved, now);
  const isShort =
    YEAR_FIRST.test(saved) || SHORTCUTS.some(({ value }) => value === saved);
  return day !== null && isShort ? inNumbers(day) : saved;
}

/** What a saved date means, for the person who fills it in. */
export function meaningOf(saved: string, now = new Date()): string {
  if (hasReference(saved)) return "Every run reads the date from this field.";
  const date = read(saved, now);
  if (!date) {
    return "Use DD/MM/YYYY, for example 24/12/2026, or words such as “in 10 days”.";
  }
  if (MOVING.test(saved.trim())) {
    return `Calculated each time the workflow runs. For a run today, this means ${inWords(date.day)}.`;
  }
  return `${date.moment ? "Fixed date and time" : "Fixed date"} · ${inWords(date.day)}`;
}

/** Whether a run can read it. What a reference gives is only known then. */
export const isDateValue = (saved: string): boolean =>
  hasReference(saved) || dayOf(saved) !== null;

/** The first day of a month that is so many months away. */
export function monthFrom(day: number, months: number): number {
  const date = new Date(day);
  return Date.UTC(date.getUTCFullYear(), date.getUTCMonth() + months, 1);
}

/** Every day of the month, and how many places are empty before a Monday week. */
export function daysOfMonth(month: number): { empty: number; days: number[] } {
  const count = (monthFrom(month, 1) - month) / DAY;
  return {
    empty: (new Date(month).getUTCDay() + 6) % 7,
    days: Array.from({ length: count }, (_, index) => month + index * DAY),
  };
}

/** How many days each key goes in a calendar. */
const STEPS: Record<string, number> = {
  ArrowLeft: -1,
  ArrowRight: 1,
  ArrowUp: -7,
  ArrowDown: 7,
};

/** The day that a key leads to, or null for a key that leads to none. */
export function dayAfterKey(day: number, key: string): number | null {
  const step = STEPS[key];
  return step === undefined ? null : day + step * DAY;
}
