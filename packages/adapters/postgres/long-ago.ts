import { limits } from "@z8x/core/limits";
import { Prisma } from "./generated/client";

/** A run that ended before this may be deleted at any moment. */
export const longAgo = Prisma.sql`(
  now() - ${limits.daysRunsAreKept}::int * interval '1 day')`;
