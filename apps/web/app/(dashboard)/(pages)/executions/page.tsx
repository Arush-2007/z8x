import {
  listKeptEvents,
  listRuns,
  listWorkflowNames,
  runStats,
} from "@z8x/adapters/postgres";
import { requireWorkspace } from "../../../../auth/workspace";
import { DashboardButton } from "../../../../dashboard/dashboard-button";
import { database } from "../../../../database";
import { KeptEventsList } from "../../../../runs/events/kept-events";
import { KeepFresh } from "../../../../runs/keep-fresh";
import { addressOf } from "../../../../runs/run-address";
import { RunFilters } from "../../../../runs/run-filters";
import { RunList, RunPages } from "../../../../runs/run-list";
import { RunStatsView } from "../../../../runs/run-stats";
import { isGoingOn, STATUSES } from "../../../../runs/words";

const PAGE_SIZE = 5;
const DAYS = 30;

export default async function Page({ searchParams }: PageProps<"/executions">) {
  const { workspace } = await requireWorkspace();
  const asked = await searchParams;
  const status = STATUSES.find((one) => one === asked.status) ?? null;
  const workflowId =
    typeof asked.workflow === "string" && asked.workflow
      ? asked.workflow
      : null;

  const parentRunId =
    typeof asked.split === "string" && asked.split ? asked.split : null;

  const scope = { workspaceId: workspace.id };
  const [stats, kept, workflows, { runs, page, pages }] = await Promise.all([
    runStats(database(), { ...scope, days: DAYS }),
    listKeptEvents(database(), {
      ...scope,
      ...(workflowId === null ? {} : { workflowId }),
    }),
    listWorkflowNames(database(), scope),
    listRuns(database(), {
      ...scope,
      status,
      workflowId,
      parentRunId,
      page: Math.trunc(Number(asked.page)) || 1,
      pageSize: PAGE_SIZE,
    }),
  ]);
  const filter = { status, workflowId, parentRunId };
  return (
    <div className="mx-auto flex w-full max-w-5xl flex-col gap-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-3xl border border-border/70 bg-card/90 px-6 py-5 shadow-sm">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight">Executions</h1>
          <p className="mt-1 text-sm text-muted-foreground">
            View your workflow execution history
          </p>
        </div>
        {workflows.some(({ id }) => id === workflowId) && workflowId && (
          <DashboardButton workflowId={workflowId} />
        )}
      </div>
      <RunStatsView stats={stats} days={DAYS} />
      <KeptEventsList kept={kept} />
      <RunFilters
        filter={filter}
        workflows={workflows}
        hasKept={kept.length > 0}
      />
      <RunList
        runs={runs}
        from={addressOf(filter, page)}
        isFiltered={Boolean(status || workflowId || parentRunId)}
      />
      <RunPages filter={filter} page={page} pages={pages} />
      <KeepFresh
        isBusy={runs.some(
          ({ status, isNameComing }) => isGoingOn(status) || isNameComing,
        )}
      />
    </div>
  );
}
