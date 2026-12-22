import { requireWorkspace } from "../../../../../auth/workspace";
import { liveResponse } from "../../../../../runs/live";

/** One run while it goes on, as server-sent events. */
export async function GET(
  request: Request,
  { params }: RouteContext<"/executions/[runId]/live">,
): Promise<Response> {
  const { workspace } = await requireWorkspace();
  const { runId } = await params;
  return liveResponse({ workspaceId: workspace.id, runId }, request.signal);
}
