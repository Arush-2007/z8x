import {
  ArrowDownIcon,
  ArrowLeftIcon,
  CircleAlertIcon,
  ClockIcon,
  LockIcon,
  WorkflowIcon,
} from "lucide-react";
import Link from "next/link";
import { GoToPart } from "../components/go-to-part";
import { LongText } from "../components/long-text";
import { Button } from "../components/ui/button";
import { dayOf } from "../plan/texts";
import { KeepFresh } from "../runs/keep-fresh";
import { NodeIcon } from "../runs/node-icon";
import { CLOSED_WORKFLOWS } from "../workflows/address";
import { StateBadge } from "../workflows/state-badge";
import { LatestRuns } from "./latest-runs";
import { inFull } from "./numbers";
import { daysName, momentName } from "./period";
import { PeriodPicker } from "./period-picker";
import { Reasons } from "./reasons";
import { Results } from "./results";
import { RunCircle } from "./run-circle";
import { RunTime } from "./run-time";
import { RunsChart } from "./runs-chart";
import { StepsTable } from "./steps-table";
import type { DashboardView } from "./view";

/** What one workflow did on the chosen days. */
export function DashboardPage({
  workflowId,
  view,
}: {
  workflowId: string;
  view: DashboardView;
}) {
  const { workflow, period, today, worked, failed, reasons } = view;
  const icons = Object.fromEntries(
    view.kinds.map(({ id, type, version }) => [
      id,
      <NodeIcon key={id} type={type} version={version} />,
    ]),
  );
  return (
    <div className="mx-auto flex w-full max-w-6xl flex-col gap-4">
      <Heading workflowId={workflowId} view={view} />
      {workflow.closedAt && (
        <ClosedNotice on={dayOf(workflow.closedAt, workflow.timeZone)} />
      )}
      {worked === 0 && failed > 0 && (
        <AllFailed failed={failed} reasons={reasons} />
      )}
      <div className="grid gap-4 lg:grid-cols-[minmax(0,2fr)_minmax(0,3fr)]">
        <RunCircle worked={worked} failed={failed} open={view.open} />
        <Results results={view.results} icons={icons} />
      </div>
      <div className="grid gap-4 lg:grid-cols-[minmax(0,2fr)_minmax(0,1fr)]">
        <RunsChart
          bars={view.bars}
          unit={view.unit}
          days={daysName(period, today)}
          worked={worked}
          failed={failed}
          isNew={workflow.lastRunAt === null && workflow.closedAt === null}
        />
        <RunTime time={view.time} icons={icons} />
      </div>
      <StepsTable
        steps={view.steps}
        goneSteps={view.goneSteps}
        stepCount={view.stepCount}
        icons={icons}
      />
      <Reasons reasons={reasons} failed={failed} />
      <LatestRuns
        workflowId={workflowId}
        months={view.months}
        groups={view.groups}
        show={view.show}
        page={view.page}
        allGroups={view.allGroups}
        allRuns={view.allRuns}
        zone={view.zone}
      />
      <GoToPart />
      <KeepFresh isBusy={view.isBusy} />
    </div>
  );
}

function Heading({
  workflowId,
  view: { workflow, period, today, zone },
}: {
  workflowId: string;
  view: DashboardView;
}) {
  const { name, timeZone, lastRunAt, nextRunAt, closedAt } = workflow;
  return (
    <header>
      <nav
        aria-label="Way back"
        className="flex items-center gap-2 text-sm text-muted-foreground"
      >
        <Link
          href={closedAt ? CLOSED_WORKFLOWS : "/workflows"}
          className="flex items-center gap-2 hover:text-foreground"
        >
          <ArrowLeftIcon className="size-4" />
          {closedAt ? "Closed workflows" : "Workflows"}
        </Link>
        <span aria-hidden="true">›</span>
        <span>Dashboard</span>
      </nav>
      <div className="mt-3 flex flex-wrap items-center justify-between gap-x-6 gap-y-3">
        <div className="flex min-w-0 flex-1 basis-80 items-center gap-4">
          <h1 className="min-w-0 text-2xl font-semibold tracking-tight">
            <LongText label="Name">{name}</LongText>
          </h1>
          <StateBadge {...workflow} />
        </div>
        <div className="flex flex-wrap gap-2 max-sm:w-full max-sm:*:flex-1">
          <PeriodPicker period={period} today={today} zone={zone} />
          {!closedAt && (
            <Button asChild>
              <Link href={`/workflows/${workflowId}`}>
                <WorkflowIcon />
                Open editor
              </Link>
            </Button>
          )}
        </div>
      </div>
      <p className="mt-1.5 flex flex-wrap items-center gap-x-6 gap-y-1 text-xs text-muted-foreground">
        <span className="flex items-center gap-1.5">
          <ClockIcon className="size-3.5" />
          {lastRunAt
            ? `Last run ${momentName(lastRunAt, timeZone)}`
            : closedAt
              ? "It never ran"
              : "No runs yet"}
        </span>
        {nextRunAt && <span>Next run {momentName(nextRunAt, timeZone)}</span>}
      </p>
    </header>
  );
}

const ClosedNotice = ({ on }: { on: string }) => (
  <div className="flex items-center gap-3 rounded-2xl border bg-muted/60 px-5 py-4 text-sm text-muted-foreground">
    <LockIcon className="size-4 shrink-0" />
    <p className="flex-1">
      <span className="font-semibold text-foreground">Closed on {on}.</span>{" "}
      This workflow won&rsquo;t run again. You can still review past activity.
    </p>
    <span className="shrink-0 text-xs max-sm:hidden">Read only</span>
  </div>
);

function AllFailed({
  failed,
  reasons,
}: {
  failed: number;
  reasons: DashboardView["reasons"];
}) {
  const [first] = reasons;
  const isOneStep = first && reasons.every(({ step }) => step === first.step);
  const runs = failed === 1 ? "The only run" : `All ${inFull(failed)} runs`;
  return (
    <div
      role="alert"
      className="flex flex-wrap items-center gap-4 rounded-2xl border border-red-500/30 bg-red-500/5 px-5 py-4"
    >
      <CircleAlertIcon className="size-5 shrink-0 text-red-600" />
      <div className="min-w-0 flex-1 basis-60 text-sm text-red-800 dark:text-red-300">
        <p className="break-words font-semibold">
          {runs} failed{isOneStep && ` at ${first.step}`}
        </p>
        {first && <LongText label="Reason">{first.reason}</LongText>}
      </div>
      <Button asChild variant="outline" size="sm">
        <a href="#runs">
          <ArrowDownIcon />
          View failed runs
        </a>
      </Button>
    </div>
  );
}
