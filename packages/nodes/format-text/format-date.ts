import { readDate } from "@z8x/core/dates";

/** Each format, shown as the last day of January. */
export const DATE_FORMATS = {
  "d/m/yyyy": "31/1/2026",
  "dd/mm/yyyy": "31/01/2026",
  "dd-mm-yyyy": "31-01-2026",
  "yyyy-mm-dd": "2026-01-31",
  "d month yyyy": "31 January 2026",
  "d mon yyyy": "31 Jan 2026",
  "mm/dd/yyyy": "01/31/2026 (month first)",
};
export type DateFormat = keyof typeof DATE_FORMATS;

/** Such as `31/1/2026`, `31.01.2026` and `31 - 01 - 2026`, also before a time. */
const NUMBERS =
  /^(\d{1,2})(?:\s*([/.-])\s*|\s+)(\d{1,2})(?:\s*\2\s*|\s+)(\d{4})(?!\d)/;
/** Such as `31January2026`, whose spaces were left out before. */
const WITHOUT_SPACES = /^(\d{1,2})(\p{L}{3,})(\d{4})(?!\d)/u;

/** The comma in `31/01/2026, 10:30`. */
const COMMA_BEFORE_TIME = /,\s*(?=\d{1,2}:\d\d)/;
/** Such as ` 5:04:32 PM` and `, 5 pm`. It is never part of the date that is written. */
const TIME_OF_12_HOURS =
  /,?\s+(?:0?[1-9]|1[0-2])(?::[0-5]\d){0,2}\s?(?:am|pm|a\.m\.|p\.m\.)$/i;

const month = (length: "long" | "short") =>
  new Intl.DateTimeFormat("en-US", { month: length, timeZone: "UTC" });
const LONG = month("long");
const SHORT = month("short");

/** Null for a text that is no date. */
export function formatDate(
  {
    text,
    dateFormat,
    dateOrder,
  }: {
    text: string;
    dateFormat: DateFormat;
    dateOrder: "day-first" | "month-first";
  },
  timeZone: string,
): string | null {
  const written = text
    .trim()
    .replace(/\s+/g, " ")
    .replace(TIME_OF_12_HOURS, "")
    .replace(COMMA_BEFORE_TIME, " ")
    .replace(NUMBERS, (_, first, _separator, second, year) =>
      dateOrder === "day-first"
        ? `${year}-${second}-${first}`
        : `${year}-${first}-${second}`,
    )
    .replace(WITHOUT_SPACES, "$1 $2 $3");
  const read = readDate(written, timeZone, new Date());
  if (!read) return null;
  const date = new Date(read.day);
  const d = `${date.getUTCDate()}`;
  const m = `${date.getUTCMonth() + 1}`;
  const yyyy = `${date.getUTCFullYear()}`;
  const dd = d.padStart(2, "0");
  const mm = m.padStart(2, "0");
  switch (dateFormat) {
    case "d/m/yyyy":
      return `${d}/${m}/${yyyy}`;
    case "dd/mm/yyyy":
      return `${dd}/${mm}/${yyyy}`;
    case "dd-mm-yyyy":
      return `${dd}-${mm}-${yyyy}`;
    case "yyyy-mm-dd":
      return `${yyyy}-${mm}-${dd}`;
    case "d month yyyy":
      return `${d} ${LONG.format(date)} ${yyyy}`;
    case "d mon yyyy":
      return `${d} ${SHORT.format(date)} ${yyyy}`;
    case "mm/dd/yyyy":
      return `${mm}/${dd}/${yyyy}`;
  }
}
