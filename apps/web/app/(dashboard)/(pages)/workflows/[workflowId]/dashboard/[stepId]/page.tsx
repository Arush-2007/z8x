import { notFound } from "next/navigation";
import { requireWorkspace } from "../../../../../../../auth/workspace";
import { StepPage } from "../../../../../../../dashboard/step/step-page";
import { readStepPage } from "../../../../../../../dashboard/step/view";

export default async function Page({
  params,
  searchParams,
}: PageProps<"/workflows/[workflowId]/dashboard/[stepId]">) {
  const { workspace } = await requireWorkspace();
  const { workflowId, stepId } = await params;
  const view = await readStepPage(
    { workspaceId: workspace.id, workflowId },
    stepId,
    await searchParams,
  );
  if (!view) notFound();
  return <StepPage workflowId={workflowId} view={view} />;
}
