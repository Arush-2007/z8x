import { requireWorkspace } from "../../../../../../../auth/workspace";
import { readContent } from "../../../../../../../dashboard/step/content";

/** What some lines on the page of a step are about, such as the rows of a sheet. */
export async function GET(
  request: Request,
  {
    params,
  }: RouteContext<"/api/workflows/[workflowId]/steps/[stepId]/content">,
): Promise<Response> {
  const { workspace } = await requireWorkspace();
  const { workflowId, stepId } = await params;
  const lines = new URL(request.url).searchParams
    .getAll("line")
    .flatMap((line) => {
      const [, runId, place] =
        /^([0-9a-f-]{36})\.(-?\d{1,9})$/.exec(line) ?? [];
      return runId ? [{ runId, place: Number(place) }] : [];
    });
  const content = await readContent(
    { workspaceId: workspace.id, workflowId },
    stepId,
    lines,
  );
  return content
    ? Response.json(content)
    : new Response("Not found", { status: 404 });
}
