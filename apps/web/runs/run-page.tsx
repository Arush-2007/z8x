"use client";

import {
  ArrowLeftIcon,
  CircleStopIcon,
  Loader2Icon,
  RedoIcon,
  RotateCwIcon,
} from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import type { ReactNode } from "react";
import { GoToPart } from "../components/go-to-part";
import { LongText } from "../components/long-text";
import { toast } from "../components/toast";
import { Button } from "../components/ui/button";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "../components/ui/card";
import { DashboardButton } from "../dashboard/dashboard-button";
import { useChange } from "../lib/use-change";
import { runAgainAction, stopRunAction, tryAgainAction } from "./actions";
import { EventButtons } from "./events/event-buttons";
import { addressOf, addressOfRun } from "./run-address";
import type { RunView } from "./run-view";
import { RunStatusIcon } from "./status-icon";
import { StepRow } from "./step-row";
import { TestBadge } from "./test-badge";
import { useLiveRun } from "./use-live-run";

export function RunPage({
  first,
  back,
  icons,
}: {
  first: RunView;
  back: { from: string; label: string };
  /** The icon of each step, by its id. */
  icons: Record<string, ReactNode>;
}) {
  const run = useLiveRun(
    first.isFinal ? null : `/executions/${first.id}/live`,
    first,
  );
  const wayBack = (
    <Link
      href={back.from}
      className="mb-4 inline-flex items-center gap-2 text-sm font-medium text-primary hover:underline"
    >
      <ArrowLeftIcon className="size-4" />
      {back.label}
    </Link>
  );
  if (!run) {
    return (
      <>
        {wayBack}
        <p className="text-sm text-muted-foreground">
          This run is gone, because its workflow was deleted.
        </p>
      </>
    );
  }
  const asked = run.steps.reduce((all, { unsure }) => all + unsure, 0);
  const failed = run.steps.findLast(({ state }) => state === "error");
  return (
    <>
      <GoToPart />
      {wayBack}
      <div className="flex flex-col gap-6 lg:flex-row lg:items-start">
        <div className="min-w-0 flex-1">
          <Card className="rounded-md shadow-none">
            <CardHeader>
              <div className="flex min-w-0 flex-wrap items-center gap-3">
                <div className="flex min-w-0 flex-1 basis-56 items-center gap-3">
                  <RunStatusIcon status={run.status} />
                  <div className="min-w-0">
                    <CardTitle className="flex items-center gap-2">
                      <h1 className="min-w-0">
                        <LongText label="Name">{run.name}</LongText>
                      </h1>
                      {run.isTest && <TestBadge />}
                    </CardTitle>
                    <CardDescription>{run.statusName}</CardDescription>
                  </div>
                </div>
                <div className="flex flex-wrap gap-2">
                  <DashboardButton workflowId={run.workflow.id} />
                  {run.event && (
                    <EventButtons
                      workflowId={run.workflow.id}
                      runId={run.id}
                      count={1}
                      canRun={run.event.canRun}
                    />
                  )}
                  {!run.isAllOver && !run.event && <StopButton run={run} />}
                  {run.canRunAgain && (
                    <RunAgainButton runId={run.id} from={back.from} />
                  )}
                </div>
              </div>
            </CardHeader>
            <CardContent className="space-y-4">
              {run.note && <Notice>{run.note}</Notice>}
              {run.status === "paused" && asked > 0 && (
                <Notice>
                  Nobody knows whether{" "}
                  {asked === 1 ? "one item" : `${asked} items`} arrived. The run
                  waits until you say so below.
                </Notice>
              )}
              {run.question && (
                <Notice>
                  <div className="flex flex-wrap items-center justify-between gap-3">
                    <p>The run waits for your answer.</p>
                    <Button asChild size="sm">
                      <Link href={run.question}>Read and answer</Link>
                    </Button>
                  </div>
                </Notice>
              )}
              {run.part && (
                <Notice>
                  This run goes on with item {run.part.number} of{" "}
                  <Link
                    href={addressOfRun(run.part.of, back.from)}
                    className="text-primary hover:underline"
                  >
                    the run that was split
                  </Link>
                  .
                </Notice>
              )}
              {run.parts && <PartsNotice run={run} parts={run.parts} />}
              {run.needsSignIn && <SignInNotice runId={run.id} />}
              <div className="grid grid-cols-2 gap-4">
                <Detail title="Workflow">
                  <Link
                    className="text-primary hover:underline"
                    href={`/workflows/${run.workflow.id}`}
                  >
                    {run.workflow.name}
                  </Link>
                </Detail>
                <Detail title="Status">{run.statusName}</Detail>
                {run.arrived && <Detail title="Arrived">{run.arrived}</Detail>}
                {run.started && <Detail title="Started">{run.started}</Detail>}
                {run.finished && (
                  <Detail title="Completed">{run.finished}</Detail>
                )}
                {run.duration && (
                  <Detail title="Duration">{run.duration}</Detail>
                )}
                {run.versions && (
                  <Detail title="Version">{run.versions}</Detail>
                )}
                <Detail title="Run ID">{run.id}</Detail>
              </div>

              <div className="mt-6 space-y-2">
                <p className="text-sm font-medium">Nodes</p>
                <ol className="space-y-2">
                  {run.steps.map((step) => (
                    <StepRow
                      key={step.id}
                      run={run}
                      step={step}
                      icon={icons[step.id]}
                    />
                  ))}
                </ol>
              </div>

              {run.status === "failed" && failed?.error && (
                <div className="mt-6 rounded-md bg-red-50 p-4 dark:bg-red-950/40">
                  <p className="mb-2 text-sm font-medium text-red-900 dark:text-red-200">
                    Error
                  </p>
                  <p className="break-words font-mono text-sm text-red-800 dark:text-red-300">
                    {failed.error}
                  </p>
                </div>
              )}
            </CardContent>
          </Card>
        </div>
        {run.skipped.length > 0 && (
          <aside className="lg:sticky lg:top-6 lg:w-72 lg:shrink-0">
            <Skipped steps={run.skipped} icons={icons} />
          </aside>
        )}
      </div>
    </>
  );
}

const Detail = ({
  title,
  children,
}: {
  title: string;
  children: ReactNode;
}) => (
  <div className="min-w-0">
    <p className="text-sm font-medium text-muted-foreground">{title}</p>
    <p className="text-sm">
      <LongText label={title}>{children}</LongText>
    </p>
  </div>
);

const Notice = ({ children }: { children: ReactNode }) => (
  <div className="rounded-md bg-muted p-4 text-sm">{children}</div>
);

function RunAgainButton({ runId, from }: { runId: string; from: string }) {
  const { isPending, run } = useChange();
  const router = useRouter();
  return (
    <Button
      variant="outline"
      size="sm"
      disabled={isPending}
      onClick={() =>
        run(
          () => runAgainAction(runId),
          (made) =>
            toast.success("Re-run started", {
              action: {
                label: "Open",
                onClick: () => router.push(addressOfRun(made.runId, from)),
              },
            }),
        )
      }
    >
      <RotateCwIcon className="size-4" />
      {isPending ? "Starting…" : "Re-run"}
    </Button>
  );
}

function StopButton({ run: { id, isStopping } }: { run: RunView }) {
  const { isPending, run } = useChange();
  const isBusy = isPending || isStopping;
  return (
    <Button
      variant="outline"
      size="sm"
      disabled={isBusy}
      title={
        isStopping ? "It stops after the step it is working on" : undefined
      }
      onClick={() =>
        run(
          () => stopRunAction(id),
          ({ isStopped }) =>
            toast.success(
              isStopped
                ? "Run stopped"
                : "The run stops after the step it is working on",
            ),
        )
      }
    >
      {isBusy ? (
        <Loader2Icon className="size-4 animate-spin" />
      ) : (
        <CircleStopIcon className="size-4" />
      )}
      {isBusy ? "Stopping…" : "Stop"}
    </Button>
  );
}

function PartsNotice({
  run: { id },
  parts: { all, open, failed },
}: {
  run: RunView;
  parts: NonNullable<RunView["parts"]>;
}) {
  const link = (text: string, status: RunView["status"] | null = null) => (
    <Link
      href={addressOf({ status, workflowId: null, parentRunId: id })}
      className="text-primary hover:underline"
    >
      {text}
    </Link>
  );
  return (
    <Notice>
      Split into {link(all === 1 ? "1 run" : `${all} runs`)}, one for each item.{" "}
      {open > 0
        ? `${open} still ${open === 1 ? "goes" : "go"} on.`
        : "All have ended."}
      {failed > 0 && ` ${failed} had errors.`}
    </Notice>
  );
}

function SignInNotice({ runId }: { runId: string }) {
  const { isPending, run } = useChange();
  return (
    <Notice>
      <div className="flex flex-wrap items-center justify-between gap-3">
        <p>
          The run is paused, because the app did not accept the sign-in. The
          step below says why. Repair it in the step or in{" "}
          <Link href="/credentials" className="text-primary hover:underline">
            Credentials
          </Link>
          , and then try again.
        </p>
        <Button
          variant="outline"
          size="sm"
          disabled={isPending}
          onClick={() =>
            run(
              () => tryAgainAction(runId),
              () => toast.success("The run goes on"),
            )
          }
        >
          <RedoIcon className="size-4" />
          Try again
        </Button>
      </div>
    </Notice>
  );
}

function Skipped({
  steps,
  icons,
}: {
  steps: RunView["skipped"];
  icons: Record<string, ReactNode>;
}) {
  return (
    <Card className="rounded-md shadow-none">
      <CardHeader>
        <CardTitle className="text-sm">Skipped ({steps.length})</CardTitle>
        <CardDescription>
          These nodes weren't reached in this run.
        </CardDescription>
      </CardHeader>
      <CardContent className="space-y-2">
        {steps.map(({ id, name }) => (
          <div
            key={id}
            className="flex items-center gap-2 rounded-md border border-dashed p-2 text-muted-foreground"
          >
            <span className="opacity-60">{icons[id]}</span>
            <LongText label="Name" className="text-sm">
              {name}
            </LongText>
          </div>
        ))}
      </CardContent>
    </Card>
  );
}
