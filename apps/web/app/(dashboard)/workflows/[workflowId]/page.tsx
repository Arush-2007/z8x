import { listKeptEvents, readDraft, readPlanEnd } from "@z8x/adapters/postgres";
import { notFound } from "next/navigation";
import { requireWorkspace } from "../../../../auth/workspace";
import { database } from "../../../../database";
import { checkForEditor } from "../../../../editor/check";
import { Editor } from "../../../../editor/editor";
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
  if (!saved) notFound();

  const { pausedAt, pauseReason, ...workflow } = saved;
  return (
    <Editor
      // Another workflow is another canvas.
      key={workflowId}
      nodes={editorNodes()}
      page={{
        ...workflow,
        workflowId,
        pause: { pausedAt, pauseReason, planEnd },
        events,
        check: await checkForEditor(saved.draft, workspaceId),
        readAt: Date.now(),
      }}
    />
  );
}
