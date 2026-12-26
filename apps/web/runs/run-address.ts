import type { RunStatus } from "@z8x/adapters/postgres";

export interface RunFilter {
  status: RunStatus | null;
  workflowId: string | null;
  /** Only the runs that a split has made of this one. */
  parentRunId?: string | null;
}

const LIST = "/executions";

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
  return query.size > 0 ? `${LIST}?${query}` : LIST;
}

/** The address of a run, with the page that its way back leads to. */
export const addressOfRun = (runId: string, from: string) =>
  from === LIST
    ? `${LIST}/${runId}`
    : `${LIST}/${runId}?${new URLSearchParams({ from })}`;

const DASHBOARD =
  /^\/workflows\/[0-9a-f-]{36}\/dashboard(\/[A-Za-z0-9_-]+)?(\?|$)/;

/**
 * Where the way back of a run leads. Anybody can write an address, so it is only
 * ever one of the pages that link to runs.
 */
export function wayBack(from: unknown): { from: string; label: string } {
  if (typeof from === "string") {
    const dashboard = DASHBOARD.exec(from);
    if (dashboard) {
      const label = dashboard[1] ? "Back to the step" : "Back to the dashboard";
      return { from, label };
    }
    if (from === LIST || from.startsWith(`${LIST}?`)) {
      return { from, label: "Back to Executions" };
    }
  }
  return { from: LIST, label: "Back to Executions" };
}
