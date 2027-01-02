import type { RunSummary } from "@z8x/adapters/postgres";
import { formatDistanceToNow } from "date-fns";
import Link from "next/link";
import { EmptyView } from "../components/entity-components";
import { LinkPending } from "../components/link-pending";
import { LongText } from "../components/long-text";
import { Button } from "../components/ui/button";
import { Card, CardDescription, CardTitle } from "../components/ui/card";
import { formatDuration } from "./format-duration";
import { addressOf, addressOfRun, type RunFilter } from "./run-address";
import { runName } from "./run-name";
import { RunStatusIcon } from "./status-icon";
import { TestBadge } from "./test-badge";
import { STATUS_NAMES, whyHeld } from "./words";

export function RunList({
  runs,
  from,
  isFiltered,
}: {
  runs: RunSummary[];
  /** The address of this page, for the way back from a run. */
  from: string;
  isFiltered: boolean;
}) {
  if (runs.length === 0) {
    return (
      <EmptyView
        message={
          isFiltered
            ? "No executions match these filters."
            : "You haven't created any executions yet. Get started by running your first workflow"
        }
      />
    );
  }
  return (
    <ul aria-label="Executions" className="flex flex-col gap-y-3.5">
      {runs.map((run) => (
        <li key={run.id}>
          <RunItem run={run} from={from} />
        </li>
      ))}
    </ul>
  );
}

function RunItem({ run, from }: { run: RunSummary; from: string }) {
  const { status, startedAt, finishedAt, createdAt } = run;
  const when = formatDistanceToNow(startedAt ?? createdAt, { addSuffix: true });
  const why = whyHeld(run);
  const details = [
    STATUS_NAMES[status],
    ...(run.splitItem === null ? [] : [`Item ${run.splitItem + 1} of a split`]),
    startedAt ? `Started ${when}` : `Added ${when}`,
    ...(startedAt && finishedAt
      ? [`Took ${formatDuration(finishedAt.getTime() - startedAt.getTime())}`]
      : []),
    ...(why ? [why] : []),
  ];
  return (
    <Link href={addressOfRun(run.id, from)} prefetch={false}>
      <Card className="flex-row items-center gap-3 rounded-2xl border-border/70 p-4 shadow-sm transition-all duration-200 hover:-translate-y-0.5 hover:bg-accent/35 hover:shadow-md">
        <div className="flex size-9 shrink-0 items-center justify-center rounded-xl bg-primary/10">
          <RunStatusIcon status={status} />
        </div>
        <div className="min-w-0">
          <div className="flex min-w-0 items-center gap-2">
            <CardTitle className="min-w-0 text-base font-medium">
              <LongText label="Name">{runName(run)}</LongText>
            </CardTitle>
            {run.isTest && <TestBadge />}
          </div>
          <CardDescription className="text-xs">
            <LongText label="Details">{details.join(" • ")}</LongText>
          </CardDescription>
        </div>
      </Card>
    </Link>
  );
}

export function RunPages({
  filter,
  page,
  pages,
}: {
  filter: RunFilter;
  page: number;
  pages: number;
}) {
  const steps = [
    { name: "Previous", to: page - 1, isPossible: page > 1 },
    { name: "Next", to: page + 1, isPossible: page < pages },
  ];
  return (
    <div className="flex w-full items-center justify-between gap-x-2 rounded-3xl border border-border/70 bg-card/85 px-5">
      <div className="flex-1 text-sm text-muted-foreground">
        Page {page} of {pages}
      </div>
      <div className="flex items-center justify-end space-x-2 py-3.5">
        {steps.map(({ name, to, isPossible }) => (
          <Button
            key={name}
            asChild={isPossible}
            disabled={!isPossible}
            variant="outline"
            size="sm"
            className="relative rounded-full"
          >
            {isPossible ? (
              <Link
                href={addressOf(filter, to)}
                prefetch={false}
                scroll={false}
              >
                {name}
                <LinkPending />
              </Link>
            ) : (
              name
            )}
          </Button>
        ))}
      </div>
    </div>
  );
}
