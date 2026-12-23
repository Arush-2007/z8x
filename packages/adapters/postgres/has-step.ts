import { Prisma } from "./generated/client";

/** Whether a version `v` has a step of one of these types. */
export const hasStepOf = (types: string[]) => Prisma.sql`EXISTS (
  SELECT 1 FROM jsonb_array_elements(v.document -> 'steps') AS step
  WHERE step ->> 'type' = ANY(${types}::text[]))`;
