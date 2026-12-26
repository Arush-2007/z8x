import { notFound } from "next/navigation";
import { requireWorkspace } from "../../../../../../auth/workspace";
import { DashboardPage } from "../../../../../../dashboard/dashboard-page";
import { readDashboard } from "../../../../../../dashboard/view";

export default async function Page({
  params,
  searchParams,
}: PageProps<"/workflows/[workflowId]/dashboard">) {
  const { workspace } = await requireWorkspace();
  const { workflowId } = await params;
  const view = await readDashboard(
    { workspaceId: workspace.id, workflowId },
    await searchParams,
  );
  if (!view) notFound();
  return <DashboardPage workflowId={workflowId} view={view} />;
}
