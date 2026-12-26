import { limits } from "@z8x/core/limits";
import { Prisma } from "./generated/client";

/** The first day of this month in UTC, which `usage.month` holds. */
export const thisMonth = Prisma.sql`date_trunc('month', now() AT TIME ZONE 'UTC')::date`;

/** How many runs a workspace `s` may start in a month. */
export const runsPerMonth = Prisma.sql`coalesce(
  (${JSON.stringify(limits.runsPerMonth)}::jsonb ->> s.plan)::int,
  ${limits.runsPerMonth.basic}::int)`;

/** When the month began that is so many before this one, on these clocks. */
export const monthStart = (
  timeZone: Prisma.Sql,
  monthsAgo: number,
) => Prisma.sql`(
  (date_trunc('month', now() AT TIME ZONE ${timeZone})
    - ${monthsAgo}::int * interval '1 month') AT TIME ZONE ${timeZone})`;

/** Whether the moment is in a month such as `2026-12`, on these clocks. */
export const isInMonth = (
  moment: Prisma.Sql,
  month: Prisma.Sql,
  timeZone: Prisma.Sql,
) => Prisma.sql`(
  ${moment} >= (${month} || '-01')::timestamp AT TIME ZONE ${timeZone}
  AND ${moment} < ((${month} || '-01')::timestamp + interval '1 month')
    AT TIME ZONE ${timeZone})`;
