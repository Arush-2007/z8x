import {
  listKeptEvents,
  readDraft,
  readPlanEnd,
  readWorkflow,
} from "@z8x/adapters/postgres";
import { notFound, redirect } from "next/navigation";
import { requireWorkspace } from "../../../../auth/workspace";
import { dashboardOf } from "../../../../dashboard/address";
import { database } from "../../../../database";
import { checkForEditor } from "../../../../editor/check";
import { Editor } from "../../../../editor/editor";
import { withPlaces } from "../../../../editor/lib/with-places";
import { editorNodes } from "../../../../editor/node-types";

/** The canvas of one workflow. */
export default async function WorkflowPage({
  params,
}: PageProps<"/workflows/[workflowId]">) {
  const { workspace } = await requireWorkspace();
  const { workflowId } = await params;
  const workspaceId = workspace.id;
  const [saved, planEnd, [events = null]] = await Promise.all([
    readDraft(database(), { workspaceId, workflowId }),
    readPlanEnd(database(), { workspaceId }),
    listKeptEvents(database(), { workspaceId, workflowId }),
  ]);
  if (!saved) {
    const closed = await readWorkflow(database(), { workspaceId, workflowId });
    // Links from before lead here, such as those of its runs.
    if (closed?.closedAt) redirect(dashboardOf(workflowId));
    notFound();
  }

  const { pausedAt, pauseReason, ...workflow } = saved;
  return (
    <Editor
      // Another workflow is another canvas.
      key={workflowId}
      nodes={editorNodes()}
      page={{
        ...workflow,
        draft: withPlaces(saved.draft),
        workflowId,
        pause: { pausedAt, pauseReason, planEnd },
        events,
        check: await checkForEditor(saved.draft, workspace),
        readAt: Date.now(),
      }}
    />
  );
}
