import { limits } from "@z8x/core/limits";
import { Prisma } from "./generated/client";
import { monthStart } from "./month";

const { sql } = Prisma;

/**
 * A run of this workspace that ended before this may be deleted at any moment.
 * Whole months go at once, as they are in the spreadsheets.
 */
export const longAgo = (workspaceId: Prisma.Sql) => sql`(
  SELECT ${monthStart(sql`z.time_zone`, limits.monthsRunsAreKept)}
  FROM workspaces z WHERE z.id = ${workspaceId})`;

/**
 * The same for every workspace, but up to two days late. An index can use it. The
 * first clocks to reach a month are 14 hours ahead, and the last ones 12 behind.
 */
export const roughlyLongAgo = sql`(
  (date_trunc('month', now() AT TIME ZONE 'UTC' + interval '14 hours')
    - ${limits.monthsRunsAreKept}::int * interval '1 month'
    + interval '12 hours') AT TIME ZONE 'UTC')`;
