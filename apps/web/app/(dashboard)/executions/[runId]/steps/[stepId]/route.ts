import { requireWorkspace } from "../../../../../../auth/workspace";
import { readStepData } from "../../../../../../runs/step-data";

/** What one step got and gave. Read only when somebody opens the step. */
export async function GET(
  _request: Request,
  { params }: RouteContext<"/executions/[runId]/steps/[stepId]">,
): Promise<Response> {
  const { workspace } = await requireWorkspace();
  const { runId, stepId } = await params;
  const data = await readStepData({ workspaceId: workspace.id, runId }, stepId);
  return data
    ? Response.json(data)
    : new Response("Not found", { status: 404 });
}
