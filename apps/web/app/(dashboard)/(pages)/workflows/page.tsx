import { type ListedWorkflow, listWorkflows } from "@z8x/adapters/postgres";
import { requireWorkspace } from "../../../../auth/workspace";
import { dayName, momentName, todayIn } from "../../../../dashboard/period";
import { database } from "../../../../database";
import { ClosedNumbers } from "../../../../workflows/closed-numbers";
import { WorkflowsPage } from "../../../../workflows/workflows-page";

const PAGE_SIZE = 5;

export default async function Page({ searchParams }: PageProps<"/workflows">) {
  const { workspace } = await requireWorkspace();
  const asked = await searchParams;
  const isClosed = asked.tab === "closed";
  const search = typeof asked.search === "string" ? asked.search : "";
  const { workflows, page, pages, current, closed } = await listWorkflows(
    database(),
    {
      workspaceId: workspace.id,
      isClosed,
      search: search.trim(),
      page: Math.trunc(Number(asked.page)) || 1,
      pageSize: PAGE_SIZE,
    },
  );
  return (
    <WorkflowsPage
      asked={{ isClosed, search, page }}
      pages={pages}
      counts={{ current, closed }}
      workflows={workflows.map((workflow) => ({
        id: workflow.id,
        name: workflow.name,
        isPublished: workflow.isPublished,
        hasChanges: workflow.hasChanges,
        stopped: workflow.stopped,
        isPaused: workflow.isPaused,
        when: whenOf(workflow),
        numbers: workflow.closedAt && (
          <ClosedNumbers workspaceId={workspace.id} workflowId={workflow.id} />
        ),
      }))}
    />
  );
}

/** Written here, so that the browser needs no code for it. */
function whenOf({ lastRunAt, closedAt, timeZone }: ListedWorkflow): string {
  if (closedAt) {
    const [day, today] = [todayIn(timeZone, closedAt), todayIn(timeZone)];
    return `Closed ${day === today ? "today" : dayName(day, today)}`;
  }
  return lastRunAt
    ? `Last run ${momentName(lastRunAt, timeZone)}`
    : "No runs yet";
}
