import { readWorkflow } from "@z8x/adapters/postgres";
import { requireWorkspace } from "../../../../../auth/workspace";
import { database } from "../../../../../database";
import { liveResponse } from "../../../../../runs/live";

/** The latest run of a workflow, as server-sent events, for the canvas. */
export async function GET(
  request: Request,
  { params }: RouteContext<"/workflows/[workflowId]/live">,
): Promise<Response> {
  const { workspace } = await requireWorkspace();
  const place = {
    workspaceId: workspace.id,
    workflowId: (await params).workflowId,
  };
  if (!(await readWorkflow(database(), place))) {
    return new Response("Not found", { status: 404 });
  }
  return liveResponse(place, request.signal);
}
