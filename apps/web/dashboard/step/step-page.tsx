import {
  ArrowLeftIcon,
  ArrowUpRightIcon,
  ClockIcon,
  TimerIcon,
  UsersIcon,
  WorkflowIcon,
} from "lucide-react";
import Link from "next/link";
import { GoToPart } from "../../components/go-to-part";
import { LongText } from "../../components/long-text";
import { Button } from "../../components/ui/button";
import { cn } from "../../lib/utils";
import { NodeIcon } from "../../runs/node-icon";
import { changed, dashboardOf, withPeriod } from "../address";
import { inFull } from "../numbers";
import { daysName, periodQuery } from "../period";
import { PeriodPicker } from "../period-picker";
import { RunCircle } from "../run-circle";
import { Section } from "../section";
import { Activity } from "./activity";
import { Setup } from "./setup-card";
import type { StepNumber, StepPageView } from "./view";

/** What one step of a workflow did on the chosen days. The same for every node. */
export function StepPage({
  workflowId,
  view,
}: {
  workflowId: string;
  view: StepPageView;
}) {
  const { worked, failed, counted, about, times } = view;
  return (
    <div className="mx-auto flex w-full max-w-6xl flex-col gap-4">
      <Heading workflowId={workflowId} view={view} />
      <div className="grid gap-4 lg:grid-cols-[minmax(0,2fr)_minmax(0,3fr)]">
        <RunCircle worked={worked} failed={failed} counted={counted.many} />
        <Numbers title={`${about} results`} numbers={view.numbers} />
      </div>
      <Activity
        about={about}
        workflowId={workflowId}
        view={view}
        icon={<NodeIcon {...view.kind} />}
      />
      <div className="grid items-start gap-4 lg:grid-cols-2 lg:items-stretch">
        <div className="flex min-w-0 flex-col gap-4">
          {times && <Times times={times} />}
          {(!times || failed > 0) && <WhatWentWrong view={view} />}
        </div>
        <Setup title={`${about} setup`} setup={view.setup} />
      </div>
      <GoToPart />
    </div>
  );
}

function Heading({
  workflowId,
  view,
}: {
  workflowId: string;
  view: StepPageView;
}) {
  const { workflowName, isClosed, name, nodeName, kind, place } = view;
  const { period, today } = view;
  const dashboard = withPeriod(
    dashboardOf(workflowId),
    new URLSearchParams(periodQuery(period)),
  );
  return (
    <header>
      <nav
        aria-label="Way back"
        className="flex min-w-0 items-center gap-2 text-sm text-muted-foreground"
      >
        <Link
          href={dashboard}
          className="flex min-w-0 items-center gap-2 hover:text-foreground"
        >
          <ArrowLeftIcon className="size-4 shrink-0" />
          <LongText label="Workflow">{workflowName}</LongText>
        </Link>
        <span aria-hidden="true">›</span>
        <span className="shrink-0">{nodeName}</span>
      </nav>
      <div className="mt-3 flex flex-wrap items-center justify-between gap-x-6 gap-y-3">
        <div className="flex min-w-0 flex-1 basis-80 items-center gap-4">
          <span className="flex size-12 shrink-0 items-center justify-center rounded-xl border bg-card shadow-sm [&_img]:size-6 [&_svg]:size-6">
            <NodeIcon {...kind} />
          </span>
          <div className="min-w-0">
            <h1 className="text-2xl font-semibold tracking-tight">
              <LongText label="Name">{name}</LongText>
            </h1>
            <p className="mt-0.5 text-xs text-muted-foreground">
              {place} · {daysName(period, today)}
            </p>
          </div>
        </div>
        <div className="flex flex-wrap gap-2 max-sm:w-full max-sm:*:flex-1">
          <PeriodPicker period={period} today={today} zone={view.zone} />
          {!isClosed && (
            <Button asChild>
              <Link href={`/workflows/${workflowId}`}>
                <WorkflowIcon />
                Open editor
              </Link>
            </Button>
          )}
        </div>
      </div>
    </header>
  );
}

const ICONS = {
  count: null,
  people: UsersIcon,
  average: ClockIcon,
  longest: TimerIcon,
};

function Numbers({ title, numbers }: { title: string; numbers: StepNumber[] }) {
  return (
    <section
      aria-label={title}
      className="min-w-0 rounded-2xl border border-border/80 bg-card px-5 py-4 shadow-sm"
    >
      <h2 className="font-semibold">{title}</h2>
      <dl className="mt-4 grid grid-cols-2 gap-x-4 gap-y-4 sm:flex sm:divide-x">
        {numbers.map(({ number, words, kind }) => {
          const Icon = ICONS[kind];
          return (
            <div
              key={words}
              className="flex min-w-0 flex-1 flex-col-reverse justify-end sm:not-first:pl-4"
            >
              <dt className="mt-1 text-sm text-muted-foreground first-letter:uppercase">
                {words}
              </dt>
              <dd className="flex items-center gap-2 text-2xl font-semibold tabular-nums tracking-tight whitespace-nowrap">
                {Icon && <Icon className="size-4.5 shrink-0 text-primary" />}
                {number}
              </dd>
            </div>
          );
        })}
      </dl>
    </section>
  );
}

/** For a step whose own numbers leave no room for them. */
function Times({ times }: { times: StepNumber[] }) {
  return (
    <Section title="Times">
      <dl className="space-y-3 border-t px-5 py-4 text-sm">
        {times.map(({ number, words }) => (
          <div key={words} className="flex justify-between gap-3">
            <dt className="text-muted-foreground">{words}</dt>
            <dd className="font-medium tabular-nums">{number}</dd>
          </div>
        ))}
      </dl>
    </Section>
  );
}

function WhatWentWrong({
  view: { reasons, failed, counted, period },
}: {
  view: StepPageView;
}) {
  return (
    <Section
      title="What went wrong"
      className="flex-1"
      side={
        <p
          className={cn(
            "text-xs",
            failed > 0
              ? "text-red-700 dark:text-red-400"
              : "text-muted-foreground",
          )}
        >
          {inFull(failed)} failed {failed === 1 ? counted.one : counted.many}
        </p>
      }
    >
      {reasons.length === 0 ? (
        <p className="border-t px-5 py-10 text-center text-sm text-muted-foreground">
          No failed {counted.many} in this period.
        </p>
      ) : (
        <div className="border-t px-5 pb-4">
          <ul>
            {reasons.map(({ reason, times, wentOn }) => (
              <li
                key={reason}
                className="flex items-center justify-between gap-4 border-b border-border/70 py-3 text-sm last:border-b-0"
              >
                <LongText label="Reason">{reason}</LongText>
                <span
                  className={cn(
                    "shrink-0 font-medium tabular-nums",
                    wentOn
                      ? "text-amber-800 dark:text-amber-400"
                      : "text-red-700 dark:text-red-400",
                  )}
                >
                  {inFull(times)}
                  <span className="sr-only">
                    {times === 1 ? " time" : " times"}
                    {wentOn && ", and the workflow went on"}
                  </span>
                </span>
              </li>
            ))}
          </ul>
          <Link
            href={`${changed("", { ...periodQuery(period), show: "failed" })}#activity`}
            className="mt-2 inline-flex items-center gap-1 text-sm text-primary hover:underline"
          >
            View failed {counted.many}
            <ArrowUpRightIcon className="size-3.5" />
          </Link>
        </div>
      )}
    </Section>
  );
}
