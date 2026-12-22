import { readWorkflow } from "@z8x/adapters/postgres";
import { notFound } from "next/navigation";
import { requireWorkspace } from "../../../../auth/workspace";
import { PageTitle } from "../../../../components/page-title";
import { database } from "../../../../database";

export default async function WorkflowPage({
  params,
}: PageProps<"/workflows/[workflowId]">) {
  const { workspace } = await requireWorkspace();
  const { workflowId } = await params;
  const workflow = await readWorkflow(database(), {
    workspaceId: workspace.id,
    workflowId,
  });
  if (!workflow) notFound();
  return <PageTitle>{workflow.name}</PageTitle>;
}
