import { Prisma } from "../generated/client";

const { sql } = Prisma;

/**
 * Whether the run `r` has done something that its history does not show yet. The
 * index `runs_history_due_idx` holds exactly these runs, so write it as it is there.
 */
export const isDue = sql`(
  r.status <> 'kept' AND r.history_status IS DISTINCT FROM r.status)`;

/** Whether a run can be deleted without a gap in the dashboards. */
export const isWritten = (run: Prisma.Sql) => sql`(
  ${run}.history_status IS NOT DISTINCT FROM ${run}.status)`;
