import type { RunStatus } from "@z8x/adapters/postgres";

export interface RunFilter {
  status: RunStatus | null;
  workflowId: string | null;
  /** Only the runs that a split has made of this one. */
  parentRunId?: string | null;
}

/** The address of the list with a filter. Changing the filter starts at page 1. */
export function addressOf(
  { status, workflowId, parentRunId }: RunFilter,
  page = 1,
): string {
  const query = new URLSearchParams();
  if (status) query.set("status", status);
  if (workflowId) query.set("workflow", workflowId);
  if (parentRunId) query.set("split", parentRunId);
  if (page > 1) query.set("page", String(page));
  return query.size > 0 ? `/executions?${query}` : "/executions";
}
