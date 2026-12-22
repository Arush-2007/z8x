import { listWorkflows } from "@z8x/adapters/postgres";
import { formatDistanceToNow } from "date-fns";
import { requireWorkspace } from "../../../../auth/workspace";
import { database } from "../../../../database";
import { WorkflowsPage } from "../../../../workflows/workflows-page";

const PAGE_SIZE = 5;

export default async function Page({ searchParams }: PageProps<"/workflows">) {
  const { workspace } = await requireWorkspace();
  const asked = await searchParams;
  const search = typeof asked.search === "string" ? asked.search : "";
  const { workflows, page, pages } = await listWorkflows(database(), {
    workspaceId: workspace.id,
    search: search.trim(),
    page: Math.trunc(Number(asked.page)) || 1,
    pageSize: PAGE_SIZE,
  });
  return (
    <WorkflowsPage
      search={search}
      page={page}
      pages={pages}
      // Written here, so that the browser needs no code for it.
      workflows={workflows.map(({ createdAt, updatedAt, ...workflow }) => ({
        ...workflow,
        created: formatDistanceToNow(createdAt, { addSuffix: true }),
        updated: formatDistanceToNow(updatedAt, { addSuffix: true }),
      }))}
    />
  );
}
