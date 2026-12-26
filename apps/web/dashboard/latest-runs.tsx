"use client";

import type { RunsShown } from "@z8x/adapters/postgres";
import {
  ArrowUpRightIcon,
  ChevronLeftIcon,
  ChevronRightIcon,
} from "lucide-react";
import Link from "next/link";
import { usePathname, useSearchParams } from "next/navigation";
import { LongText } from "../components/long-text";
import { Button } from "../components/ui/button";
import { cn } from "../lib/utils";
import { addressOfRun } from "../runs/run-address";
import { RunStatusIcon } from "../runs/status-icon";
import { STATUS_NAMES } from "../runs/words";
import { changed } from "./address";
import { inFull } from "./numbers";
import { Section } from "./section";
import { useChosen } from "./use-chosen";
import type { DashboardView, GroupView, RunView } from "./view";

const FILTERS: Record<RunsShown, string> = {
  all: "All",
  worked: "Successful",
  failed: "Failed",
};
const GROUPS_PER_PAGE = 5;

const COLUMNS =
  "md:grid md:grid-cols-[minmax(0,1.5fr)_minmax(0,1.1fr)_minmax(0,1.1fr)_minmax(0,0.8fr)_minmax(0,1.9fr)_6rem] md:items-center md:gap-x-4";

export function LatestRuns({
  groups,
  show,
  page,
  allGroups,
  allRuns,
  zone,
}: Pick<
  DashboardView,
  "groups" | "show" | "page" | "allGroups" | "allRuns" | "zone"
>) {
  const query = useSearchParams();
  const path = usePathname();
  const [open, setOpen] = useChosen("open");
  const at = (parts: Record<string, string>) =>
    `${path}${changed(query, { open: "", ...parts })}#runs`;
  const first = (page - 1) * GROUPS_PER_PAGE + 1;
  const last = first + groups.length - 1;
  const runs = allRuns === 1 ? "1 run" : `${inFull(allRuns)} runs`;
  return (
    <Section
      id="runs"
      title="Latest runs"
      beside={zone}
      side={
        <nav
          aria-label="Which runs"
          className="flex rounded-lg border bg-muted/50 p-0.5"
        >
          {Object.entries(FILTERS).map(([one, name]) => (
            <Link
              key={one}
              href={at({ show: one === "all" ? "" : one, page: "" })}
              scroll={false}
              aria-current={one === show ? "true" : undefined}
              className={cn(
                "rounded-md px-3 py-1.5 text-xs outline-none focus-visible:ring-[3px] focus-visible:ring-ring/50",
                one === show
                  ? "bg-primary font-medium text-primary-foreground"
                  : "text-muted-foreground hover:text-foreground",
              )}
            >
              {name}
            </Link>
          ))}
        </nav>
      }
    >
      {groups.length === 0 ? (
        <p className="border-t px-5 py-8 text-center text-sm text-muted-foreground">
          {show === "all"
            ? "No runs in this period."
            : `No ${FILTERS[show].toLowerCase()} runs in this period.`}
        </p>
      ) : (
        <>
          <div
            aria-hidden="true"
            className={cn(
              "hidden border-y bg-muted/60 px-5 py-2.5 text-xs text-muted-foreground",
              COLUMNS,
            )}
          >
            <span>Run</span>
            <span>Started</span>
            <span>Ended</span>
            <span>Duration</span>
            <span>Result</span>
          </div>
          <ul className="max-md:border-t">
            {groups.map((group) => {
              const [run] = group.runs;
              if (group.name === null) {
                return run && <RunRow key={group.key} run={run} />;
              }
              const isOpen = open.includes(group.key);
              return (
                <GroupRow
                  key={group.key}
                  group={group}
                  name={group.name}
                  isOpen={isOpen}
                  onToggle={() =>
                    setOpen(
                      isOpen
                        ? open.filter((key) => key !== group.key)
                        : [...open, group.key],
                    )
                  }
                />
              );
            })}
          </ul>
        </>
      )}
      {groups.length > 0 && (
        <div className="flex items-center justify-between gap-3 border-t px-5 py-3">
          <p className="text-xs text-muted-foreground">
            {allGroups === allRuns
              ? `${first}–${last} of ${runs}`
              : `${first}–${last} of ${inFull(allGroups)} groups · ${runs}`}
          </p>
          <div className="flex gap-2">
            <PageButton
              name="Newer runs"
              href={
                page > 1
                  ? at({ page: page > 2 ? String(page - 1) : "" })
                  : undefined
              }
            >
              <ChevronLeftIcon />
            </PageButton>
            <PageButton
              name="Older runs"
              href={
                last < allGroups ? at({ page: String(page + 1) }) : undefined
              }
            >
              <ChevronRightIcon />
            </PageButton>
          </div>
        </div>
      )}
    </Section>
  );
}

function PageButton({
  name,
  href,
  children,
}: {
  name: string;
  href: string | undefined;
  children: React.ReactNode;
}) {
  return (
    <Button
      asChild={href !== undefined}
      disabled={href === undefined}
      variant="outline"
      size="icon"
      className="size-8"
      aria-label={name}
    >
      {href === undefined ? (
        children
      ) : (
        <Link href={href} scroll={false}>
          {children}
        </Link>
      )}
    </Button>
  );
}

function GroupRow({
  group,
  name,
  isOpen,
  onToggle,
}: {
  group: GroupView;
  name: string;
  isOpen: boolean;
  onToggle: () => void;
}) {
  const { worked, failed, open, runs, more, allRuns } = group;
  const parts = [
    ...(worked > 0 ? [{ text: `${inFull(worked)} worked`, look: GREEN }] : []),
    ...(failed > 0
      ? [
          {
            text: `${inFull(failed)} failed`,
            look: "text-red-700 dark:text-red-400",
          },
        ]
      : []),
    ...(open > 0
      ? [
          {
            text: `${inFull(open)} not finished`,
            look: "text-muted-foreground",
          },
        ]
      : []),
  ];
  return (
    <li className="border-b border-border/70 last:border-b-0">
      <button
        type="button"
        aria-expanded={isOpen}
        className={cn(
          "block w-full px-5 py-3 text-left text-sm hover:bg-accent/60",
          isOpen && "bg-primary/10",
          COLUMNS,
        )}
        onClick={onToggle}
      >
        <span className="flex min-w-0 items-center gap-2 font-medium">
          <ChevronRightIcon
            className={cn(
              "size-4 shrink-0 text-primary transition-transform",
              isOpen && "rotate-90",
            )}
          />
          <span className="min-w-0 break-words">{name}</span>
        </span>
        <Times {...group} isMovedIn />
        <span className="flex flex-wrap gap-x-2 text-xs font-medium max-md:mt-1 max-md:pl-6">
          {parts.length === 0
            ? "Stopped"
            : parts.map(({ text, look }, index) => (
                <span key={text} className={look}>
                  {text}
                  {index < parts.length - 1 && ", "}
                </span>
              ))}
        </span>
        <span className="text-xs text-primary max-md:mt-1 max-md:block max-md:pl-6 md:text-right">
          {isOpen ? "Collapse" : "Show runs"}
        </span>
      </button>
      {isOpen && (
        <div className="bg-muted/40">
          <ul>
            {runs.map((run) => (
              <RunRow key={run.id} run={run} isInGroup />
            ))}
          </ul>
          {more > 0 && (
            <p className="px-5 py-3 pl-11 text-xs text-muted-foreground">
              And {inFull(more)} more.{" "}
              <Link href={allRuns} className="text-primary hover:underline">
                Show them on Executions
              </Link>
            </p>
          )}
        </div>
      )}
    </li>
  );
}

const GREEN = "text-green-700 dark:text-green-400";

function Times({
  started,
  ended,
  took,
  waited = null,
  isMovedIn,
}: {
  started: string | null;
  ended: string | null;
  took: string;
  waited?: string | null;
  isMovedIn: boolean;
}) {
  return (
    <span
      className={cn(
        "mt-1 flex flex-wrap gap-x-2 text-xs text-muted-foreground tabular-nums md:contents",
        isMovedIn && "max-md:pl-6",
      )}
    >
      <span className="md:text-foreground">{started ?? "—"}</span>
      <span className="md:hidden">–</span>
      <span className="md:text-foreground">{ended ?? "—"}</span>
      <span className="md:text-foreground">
        {took}
        {waited && (
          <span className="text-muted-foreground md:block">
            {" "}
            + {waited} waiting
          </span>
        )}
      </span>
    </span>
  );
}

const LOOKS: Partial<Record<RunView["status"], string>> = {
  succeeded: "bg-green-500/10 text-green-800 dark:text-green-400",
  failed: "bg-red-500/10 text-red-700 dark:text-red-400",
  done_with_errors: "bg-amber-500/15 text-amber-800 dark:text-amber-400",
  paused: "bg-amber-500/15 text-amber-800 dark:text-amber-400",
  running: "bg-primary/10 text-primary",
};

function RunRow({
  run,
  isInGroup = false,
}: {
  run: RunView;
  isInGroup?: boolean;
}) {
  const query = useSearchParams();
  const path = usePathname();
  const text = query.toString();
  return (
    <li
      className={cn(
        "border-b border-border/70 px-5 py-3 text-sm last:border-b-0",
        COLUMNS,
      )}
    >
      <span className={cn("block min-w-0 font-medium", isInGroup && "pl-6")}>
        <LongText label="Name">{run.name}</LongText>
      </span>
      <Times {...run} isMovedIn={isInGroup} />
      <span
        className={cn(
          "flex min-w-0 flex-wrap items-center gap-x-3 gap-y-1 max-md:mt-1.5",
          isInGroup && "max-md:pl-6",
        )}
      >
        <span
          className={cn(
            "flex shrink-0 items-center gap-1.5 rounded-full px-2 py-0.5 text-xs font-medium [&_svg]:size-3.5",
            LOOKS[run.status] ?? "bg-muted text-muted-foreground",
          )}
        >
          <RunStatusIcon status={run.status} />
          {STATUS_NAMES[run.status]}
        </span>
        {run.wrong && (
          <span className="min-w-0 text-xs text-muted-foreground">
            <LongText label="Step">{run.wrong}</LongText>
          </span>
        )}
      </span>
      <span
        className={cn(
          "block text-xs max-md:mt-1.5 md:text-right",
          isInGroup && "max-md:pl-6",
        )}
      >
        {run.isGone ? (
          <span className="text-muted-foreground">Run deleted</span>
        ) : (
          <Link
            href={addressOfRun(run.id, text ? `${path}?${text}` : path)}
            prefetch={false}
            className="inline-flex items-center gap-1 text-primary hover:underline"
          >
            View run
            <ArrowUpRightIcon className="size-3" />
          </Link>
        )}
      </span>
    </li>
  );
}
