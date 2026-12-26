export * from "./months";

const DAY = 86_400_000;

/** Such as `09:30`, `T9:30:00.000Z` or `09:30 +05:30`, after a day. */
const TIME =
  /(?:T|\s+)(\d\d?):(\d\d)(?::(\d\d)(?:\.\d+)?)?\s*(Z|[+-]\d\d:?\d\d)?$/i;
/** Such as `2027-01-31`, `2027-1-31` and `2027/01/31`. */
const YEAR_FIRST = /^(\d{4})([-/])(\d\d?)\2(\d\d?)$/;
/** Such as `31 Jan 2027`, `31st January, 2027` and `31-Jan-2027`. */
const DAY_FIRST =
  /^(\d{1,2})(?:st|nd|rd|th)?[\s-]+([a-z]+)\.?,?[\s-]+(\d{4})$/i;
/** Such as `Jan 31, 2027`. */
const MONTH_FIRST = /^([a-z]+)\.?\s+(\d{1,2})(?:st|nd|rd|th)?,?\s+(\d{4})$/i;
const MONTHS = [
  "january",
  "february",
  "march",
  "april",
  "may",
  "june",
  "july",
  "august",
  "september",
  "october",
  "november",
  "december",
];

/** What a text says, before anybody knows on whose clocks. */
interface Written {
  /** What the clocks show, written as if it were UTC. */
  clock: number;
  /** False for a day alone, whose clock is at its start. */
  hasTime: boolean;
  /** Such as `Z` or `+05:30`, if the text names one. */
  offset?: string;
}

/** A date that was read once, to compare it with many others. */
export interface ReadDate {
  /** The start of its day, written as if it were UTC. */
  day: number;
  /**
   * Null when the text named only a day. Worked out only when it is needed, because
   * asking what the clocks of a zone show is by far the slowest part.
   */
  moment: (() => number) | null;
}

/**
 * Reads a date such as `2027-01-31`, `31 Jan 2027`, `2027-01-31 09:30` or
 * `2027-01-31T09:30:00+05:30`. Without a time, it is the start of that day. A time
 * that names no zone is one on the clocks of `timeZone`. Null for any other text,
 * also for `02/03/2027`, which is another day in India than in America.
 */
export function readMoment(text: string, timeZone: string): Date | null {
  const written = read(text);
  return written && new Date(momentOf(written, timeZone));
}

/**
 * Reads the same dates to compare them, and also `today`, `tomorrow`, `yesterday`,
 * `7 days ago` and `in 3 days`, by the calendar of `timeZone`.
 */
export function readDate(
  text: string,
  timeZone: string,
  now: Date,
): ReadDate | null {
  const days = daysFromToday(text.trim().toLowerCase());
  if (days !== null) {
    return { day: dayOf(now.getTime(), timeZone) + days * DAY, moment: null };
  }
  const written = read(text);
  if (!written) return null;
  if (!written.hasTime) return { day: written.clock, moment: null };
  let known: number | undefined;
  const moment = () => {
    known ??= momentOf(written, timeZone);
    return known;
  };
  const day =
    written.offset === undefined
      ? startOf(written.clock)
      : dayOf(moment(), timeZone);
  return { day, moment };
}

/**
 * Below 0 when `a` is before `b`, and 0 when they are the same. Two times are
 * compared exactly. If either names only a day, the days are compared, so that
 * nothing is after the day it is on.
 */
export const compareDates = (a: ReadDate, b: ReadDate): number =>
  a.moment && b.moment ? a.moment() - b.moment() : a.day - b.day;

function daysFromToday(text: string): number | null {
  if (text === "today") return 0;
  if (text === "tomorrow") return 1;
  if (text === "yesterday") return -1;
  const ago = /^(\d+) days? ago$/.exec(text)?.[1];
  if (ago) return -Number(ago);
  const ahead = /^in (\d+) days?$/.exec(text)?.[1];
  return ahead ? Number(ahead) : null;
}

/** The day that the calendars of a zone show at a moment. */
const dayOf = (moment: number, timeZone: string) =>
  startOf(moment + msAhead(timeZone, moment));

const startOf = (clock: number) => Math.floor(clock / DAY) * DAY;

const momentOf = ({ clock, offset }: Written, timeZone: string) =>
  offset === undefined ? onClocksOf(timeZone, clock) : clock - msOf(offset);

function read(given: string): Written | null {
  const text = given.trim();
  const time = TIME.exec(text);
  const start = readDay(time ? text.slice(0, time.index) : text);
  if (start === null) return null;
  if (!time) return { clock: start, hasTime: false };
  const [hour = 0, minute = 0, second = 0] = time
    .slice(1, 4)
    .map((part) => Number(part ?? 0));
  if (hour > 23 || minute > 59 || second > 59) return null;
  return {
    clock: start + ((hour * 60 + minute) * 60 + second) * 1000,
    hasTime: true,
    offset: time[4],
  };
}

/** The start of a day, written as if it were UTC. */
function readDay(text: string): number | null {
  const numbers = YEAR_FIRST.exec(text);
  if (numbers) {
    const [, year, , month, day] = numbers;
    return startOfDay(Number(year), Number(month), Number(day));
  }
  const [, day, name, year] = DAY_FIRST.exec(text) ?? [];
  const [, otherName, otherDay, otherYear] = MONTH_FIRST.exec(text) ?? [];
  return startOfDay(
    Number(year ?? otherYear),
    monthOf(name ?? otherName ?? ""),
    Number(day ?? otherDay),
  );
}

/** From 1. It is 0 for a text that names no month. */
function monthOf(name: string): number {
  const text = name.toLowerCase();
  return (
    MONTHS.findIndex(
      (month) =>
        text === month ||
        text === month.slice(0, 3) ||
        (text === "sept" && month === "september"),
    ) + 1
  );
}

/** Null for one that no calendar has, which JavaScript would turn into another. */
function startOfDay(year: number, month: number, day: number): number | null {
  const start = new Date(Date.UTC(year, month - 1, day));
  const isReal =
    start.getUTCFullYear() === year &&
    start.getUTCMonth() === month - 1 &&
    start.getUTCDate() === day;
  return isReal ? start.getTime() : null;
}

/** The time that an offset such as `+05:30` is ahead of UTC. */
function msOf(offset: string): number {
  if (offset.toUpperCase() === "Z") return 0;
  const sign = offset.startsWith("-") ? -1 : 1;
  const digits = offset.replace(/\D/g, "");
  return (
    sign * (Number(digits.slice(0, 2)) * 60 + Number(digits.slice(2))) * 60_000
  );
}

/** When the clocks of a zone show this time, which is written as if it were UTC. */
function onClocksOf(timeZone: string, clock: number): number {
  const first = clock - msAhead(timeZone, clock);
  const second = clock - msAhead(timeZone, first);
  // Clocks that go forward jump over an hour. A time in it means the one after.
  const isShown = second + msAhead(timeZone, second) === clock;
  return isShown ? second : Math.max(first, second);
}

/**
 * Making a formatter takes far longer than using it, and a step may compare a
 * hundred thousand dates. So each zone has one, and there are only so many zones.
 */
const clocks = new Map<string, Intl.DateTimeFormat>();

function clockOf(timeZone: string): Intl.DateTimeFormat {
  const known = clocks.get(timeZone);
  if (known) return known;
  const clock = new Intl.DateTimeFormat("en-US", {
    timeZone,
    hourCycle: "h23",
    year: "numeric",
    month: "numeric",
    day: "numeric",
    hour: "numeric",
    minute: "numeric",
    second: "numeric",
  });
  clocks.set(timeZone, clock);
  return clock;
}

/** How far the clocks of a zone are ahead of UTC at a moment. */
function msAhead(timeZone: string, moment: number): number {
  const parts = clockOf(timeZone).formatToParts(moment);
  const part = (type: Intl.DateTimeFormatPartTypes) =>
    Number(parts.find((found) => found.type === type)?.value);
  return (
    Date.UTC(
      part("year"),
      part("month") - 1,
      part("day"),
      part("hour"),
      part("minute"),
      part("second"),
    ) -
    Math.floor(moment / 1000) * 1000
  );
}
