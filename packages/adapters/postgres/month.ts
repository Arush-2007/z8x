import { limits } from "@z8x/core/limits";
import { Prisma } from "./generated/client";

/** The first day of this month in UTC, which `usage.month` holds. */
export const thisMonth = Prisma.sql`date_trunc('month', now() AT TIME ZONE 'UTC')::date`;

/** How many runs a workspace `s` may start in a month. */
export const runsPerMonth = Prisma.sql`coalesce(
  (${JSON.stringify(limits.runsPerMonth)}::jsonb ->> s.plan)::int,
  ${limits.runsPerMonth.basic}::int)`;
