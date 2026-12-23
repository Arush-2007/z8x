const WRITTEN =
  /^(\d{4})-(\d\d)-(\d\d)(?:[T ](\d\d):(\d\d)(?::(\d\d)(?:\.\d+)?)?\s*(Z|[+-]\d\d:?\d\d)?)?$/i;

/**
 * Reads a date such as `2027-01-31`, `2027-01-31 09:30` or
 * `2027-01-31T09:30:00+05:30`. Without a time, it is the start of that day. A time
 * that names no zone is one on the clocks of `timeZone`. Null for any other text.
 */
export function readMoment(text: string, timeZone: string): Date | null {
  const parts = WRITTEN.exec(text.trim());
  const [year = 0, month = 0, day = 0, hour = 0, minute = 0, second = 0] = (
    parts ?? []
  )
    .slice(1, 7)
    .map((part) => Number(part ?? 0));
  const clock = Date.UTC(year, month - 1, day, hour, minute, second);
  // Such as 31 February, which JavaScript would turn into another day.
  const isReal =
    parts &&
    new Date(clock).toISOString().startsWith(text.trim().slice(0, 10)) &&
    hour < 24 &&
    minute < 60 &&
    second < 60;
  if (!isReal) return null;
  const offset = parts[7];
  if (offset === undefined) return onClocksOf(timeZone, clock);
  return new Date(clock - msOf(offset));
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
function onClocksOf(timeZone: string, clock: number): Date {
  const first = clock - msAhead(timeZone, clock);
  const second = clock - msAhead(timeZone, first);
  // Clocks that go forward jump over an hour. A time in it means the one after.
  const isShown = second + msAhead(timeZone, second) === clock;
  return new Date(isShown ? second : Math.max(first, second));
}

/** How far the clocks of a zone are ahead of UTC at a moment. */
function msAhead(timeZone: string, moment: number): number {
  const parts = new Intl.DateTimeFormat("en-US", {
    timeZone,
    hourCycle: "h23",
    year: "numeric",
    month: "numeric",
    day: "numeric",
    hour: "numeric",
    minute: "numeric",
    second: "numeric",
  }).formatToParts(moment);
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
