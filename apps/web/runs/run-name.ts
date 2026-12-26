import type { RunSummary } from "@z8x/adapters/postgres";

/**
 * What a run is called: the name that its workflow has now, and what tells it
 * apart from the others, such as “New jobs_2004” or “New jobs_#12”. Without the
 * second, it is the time when it started.
 */
export const runName = ({
  workflowName,
  ownName,
  startedAt,
  createdAt,
  timeZone,
}: Pick<
  RunSummary,
  "workflowName" | "ownName" | "startedAt" | "createdAt" | "timeZone"
>): string =>
  `${workflowName}_${ownName ?? timeOf(startedAt ?? createdAt, timeZone)}`;

/** Such as “23 Dec, 17:05:00”. */
export const timeOf = (date: Date, timeZone: string) =>
  date.toLocaleString("en-GB", {
    day: "numeric",
    month: "short",
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
    timeZone,
  });
