import type { RunStatus } from "@z8x/adapters/postgres";

export interface RunFilter {
  status: RunStatus | null;
  workflowId: string | null;
}

/** The address of the list with a filter. Changing the filter starts at page 1. */
export function addressOf({ status, workflowId }: RunFilter, page = 1): string {
  const query = new URLSearchParams();
  if (status) query.set("status", status);
  if (workflowId) query.set("workflow", workflowId);
  if (page > 1) query.set("page", String(page));
  return query.size > 0 ? `/executions?${query}` : "/executions";
}
