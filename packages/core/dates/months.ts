import { limits } from "../limits";

/** Such as “December 2026”, for a month such as `2026-12`. */
export const monthName = (month: string): string =>
  firstDay(month, 0).toLocaleDateString("en-GB", {
    month: "long",
    year: "numeric",
    timeZone: "UTC",
  });

/** From when on the runs of a month are deleted, such as “1 February 2027”. */
export const monthDeletedFrom = (month: string): string =>
  firstDay(month, limits.monthsRunsAreKept + 1).toLocaleDateString("en-GB", {
    day: "numeric",
    month: "long",
    year: "numeric",
    timeZone: "UTC",
  });

function firstDay(month: string, monthsLater: number): Date {
  const day = new Date(`${month}-01T00:00:00Z`);
  day.setUTCMonth(day.getUTCMonth() + monthsLater);
  return day;
}
