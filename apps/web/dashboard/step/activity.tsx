"use client";

import {
  ArrowUpRightIcon,
  ChevronDownIcon,
  ChevronRightIcon,
  CircleAlertIcon,
  CircleCheckIcon,
  CircleMinusIcon,
  CircleXIcon,
  SearchIcon,
  SplitIcon,
} from "lucide-react";
import Link from "next/link";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { type ReactNode, useEffect, useRef, useState } from "react";
import { later } from "../../components/later";
import { LongText } from "../../components/long-text";
import { Button } from "../../components/ui/button";
import { Input } from "../../components/ui/input";
import { cn } from "../../lib/utils";
import { addressOfRun } from "../../runs/run-address";
import { changed } from "../address";
import { FindBranch } from "../find-branch";
import { Choices, Pages } from "../list-links";
import { inFull } from "../numbers";
import { Section } from "../section";
import type { Said } from "./line-words";
import type { StepLineView, StepPageView } from "./view";

const ContentDialog = later(() =>
  import("./content-dialog").then((loaded) => loaded.ContentDialog),
);

/** Of more, the names would not fit side by side. */
const WAYS_SIDE_BY_SIDE = 3;
const TYPING_ENDS_MS = 400;

/** One line for each thing that the step did, the newest first. */
export function Activity({
  about,
  workflowId,
  icon,
  view,
}: {
  about: string;
  workflowId: string;
  icon: ReactNode;
  view: StepPageView;
}) {
  const query = useSearchParams();
  const path = usePathname();
  const { lines, page, onlyFailed, way, ways, all, allFailed, isTrigger } =
    view;
  const at = (parts: Record<string, string>) =>
    `${path}${changed(query, parts)}#activity`;
  const count = onlyFailed ? allFailed : all;
  const first = (page - 1) * view.pageSize + 1;
  const last = first + lines.length - 1;
  const columns = isTrigger ? WITHOUT_TIME : WITH_TIME;
  const isFiltered = onlyFailed || way !== null || view.search.text !== "";
  return (
    <Section
      id="activity"
      title={`${about} activity`}
      beside={view.zone}
      side={
        <div className="flex flex-wrap items-center gap-2 max-sm:w-full">
          <Search {...view.search} />
          {ways.length > 1 && (
            <Ways
              ways={ways}
              chosen={way}
              hrefOf={(way) => at({ way, page: "" })}
            />
          )}
          <Choices
            label="Which lines"
            choices={[
              {
                name: `All ${inFull(all)}`,
                href: at({ show: "", page: "" }),
                isChosen: !onlyFailed,
              },
              {
                name: `Failed ${inFull(allFailed)}`,
                href: at({ show: "failed", page: "" }),
                isChosen: onlyFailed,
              },
            ]}
          />
        </div>
      }
    >
      {lines.length === 0 ? (
        <p className="border-t px-5 py-10 text-center text-sm text-muted-foreground">
          {isFiltered
            ? "Nothing fits this search and these filters."
            : "It did nothing in this period."}
        </p>
      ) : (
        <>
          <div
            aria-hidden="true"
            className={cn(
              "hidden border-y bg-muted/60 px-5 py-2.5 text-xs text-muted-foreground",
              columns,
            )}
          >
            <span>Result</span>
            <span>Activity</span>
            <span>Started</span>
            <span>Ended</span>
            {!isTrigger && <span>Duration</span>}
          </div>
          <ul className="px-5 max-md:border-t">
            {lines.map((line) => (
              <Line
                key={line.key}
                line={line}
                columns={columns}
                contentAddress={`/api/workflows/${workflowId}/steps/${view.stepId}/content`}
                stepName={view.name}
                zone={view.zone}
                icon={icon}
              />
            ))}
          </ul>
          <Pages
            what={view.counted.many}
            newer={
              page > 1 ? at({ page: page > 2 ? String(page - 1) : "" }) : null
            }
            older={last < count ? at({ page: String(page + 1) }) : null}
          >
            {first}–{last} of {countInWords(view, count)}
          </Pages>
        </>
      )}
    </Section>
  );
}

/** Such as “91 runs”, or “130 lines · 91 runs” if some runs have several. */
function countInWords(
  { counted, runs }: Pick<StepPageView, "counted" | "runs">,
  count: number,
): string {
  const words = (number: number, { one, many }: typeof counted) =>
    `${inFull(number)} ${number === 1 ? one : many}`;
  if (count === runs || counted.many !== "runs") return words(count, counted);
  return `${words(count, { one: "line", many: "lines" })} · ${words(runs, counted)}`;
}

const WITH_TIME =
  "md:grid md:grid-cols-[7.5rem_minmax(0,1fr)_8.5rem_8.5rem_4.5rem_6rem] md:items-start md:gap-x-4";
const WITHOUT_TIME =
  "md:grid md:grid-cols-[7.5rem_minmax(0,1fr)_8.5rem_8.5rem_6rem] md:items-start md:gap-x-4";

/** Looks for the text a moment after the last letter. */
function Search({ text, hint }: StepPageView["search"]) {
  const router = useRouter();
  const [typed, setTyped] = useState(text);
  const waiting = useRef<ReturnType<typeof setTimeout>>(undefined);
  useEffect(() => () => clearTimeout(waiting.current), []);
  const look = (next: string) => {
    clearTimeout(waiting.current);
    // Read now, because a filter may have been chosen while the person typed.
    const { pathname, search } = window.location;
    const query = new URLSearchParams(search);
    if ((query.get("q") ?? "") === next.trim()) return;
    router.replace(
      `${pathname}${changed(query, { q: next.trim(), page: "" })}`,
      { scroll: false },
    );
  };
  return (
    <search className="relative max-sm:w-full">
      <SearchIcon className="pointer-events-none absolute top-1/2 left-2.5 size-4 -translate-y-1/2 text-muted-foreground" />
      <Input
        type="search"
        aria-label={hint}
        placeholder={hint}
        className="h-9 w-full pl-8 text-sm sm:w-72"
        value={typed}
        onChange={({ target: { value } }) => {
          setTyped(value);
          clearTimeout(waiting.current);
          waiting.current = setTimeout(() => look(value), TYPING_ENDS_MS);
        }}
        onKeyDown={({ key }) => {
          if (key === "Enter") look(typed);
        }}
      />
    </search>
  );
}

function Ways({
  ways,
  chosen,
  hrefOf,
}: {
  ways: StepPageView["ways"];
  chosen: string | null;
  hrefOf: (way: string) => string;
}) {
  const router = useRouter();
  const all = { id: "", name: "All paths", count: "" };
  if (ways.length <= WAYS_SIDE_BY_SIDE) {
    return (
      <Choices
        label="Which path"
        choices={[{ ...all, name: "All" }, ...ways].map(({ id, name }) => ({
          name,
          href: hrefOf(id),
          isChosen: id === (chosen ?? ""),
        }))}
      />
    );
  }
  const name = ways.find(({ id }) => id === chosen)?.name ?? all.name;
  return (
    <FindBranch
      branches={[all, ...ways]}
      onChoose={(id) => router.push(hrefOf(id), { scroll: false })}
    >
      <Button
        variant="outline"
        className="h-auto min-h-9 max-w-56 bg-card py-1.5 text-left whitespace-normal"
      >
        <SplitIcon />
        <span className="wrap-anywhere">{name}</span>
        <ChevronDownIcon className="text-muted-foreground" />
      </Button>
    </FindBranch>
  );
}

const LOOKS: Record<
  Said["look"],
  { icon: typeof CircleXIcon; label: string; below: string }
> = {
  good: {
    icon: CircleCheckIcon,
    label: "bg-green-500/10 text-green-800 dark:text-green-400",
    below: "text-muted-foreground",
  },
  quiet: {
    icon: CircleMinusIcon,
    label: "bg-muted text-muted-foreground",
    below: "text-muted-foreground",
  },
  wentOn: {
    icon: CircleAlertIcon,
    label: "bg-amber-500/15 text-amber-800 dark:text-amber-400",
    below: "text-amber-800 dark:text-amber-400",
  },
  failed: {
    icon: CircleXIcon,
    label: "bg-red-500/10 text-red-700 dark:text-red-400",
    below: "text-red-700 dark:text-red-400",
  },
};

function Line({
  line,
  columns,
  contentAddress,
  stepName,
  zone,
  icon,
}: {
  line: StepLineView;
  columns: string;
  contentAddress: string;
  stepName: string;
  zone: string;
  icon: ReactNode;
}) {
  const { said, runName, started, ended, took, runs, more, opens } = line;
  const [isOpen, setIsOpen] = useState(false);
  const [showsRuns, setShowsRuns] = useState(false);
  const look = LOOKS[said.look];
  const [only] = runs;
  const isAlone = runs.length + more === 1;
  return (
    <li className="border-b border-border/70 py-3.5 text-sm last:border-b-0">
      <div className={columns}>
        <div className="min-w-0 max-md:flex max-md:items-center max-md:gap-2">
          <span
            className={cn(
              "inline-flex max-w-full items-center gap-1.5 rounded-full px-2 py-0.5 text-xs font-medium",
              look.label,
            )}
          >
            <look.icon className="size-3.5 shrink-0" />
            {said.label}
          </span>
          {runName !== null && (
            <span className="block text-xs text-muted-foreground md:mt-1.5 md:pl-0.5">
              <LongText label="Run">{runName}</LongText>
            </span>
          )}
        </div>
        <div className="min-w-0 max-md:mt-1.5">
          <p className="font-medium">
            <LongText label="Activity">{said.text}</LongText>
          </p>
          {said.below && (
            <p className={cn("mt-1 text-xs", look.below)}>
              <LongText label="Details">{said.below}</LongText>
            </p>
          )}
          {opens && (
            <button
              type="button"
              aria-haspopup="dialog"
              className="mt-1 rounded-sm text-xs text-primary outline-none hover:underline focus-visible:ring-[3px] focus-visible:ring-ring/50"
              onPointerEnter={ContentDialog.preload}
              onFocus={ContentDialog.preload}
              onClick={() => setIsOpen(true)}
            >
              {opens.button}
            </button>
          )}
        </div>
        <span className="mt-1 flex flex-wrap gap-x-2 text-xs text-muted-foreground tabular-nums md:contents">
          <span className="md:py-0.5 md:text-foreground">{started}</span>
          <span className="md:hidden">–</span>
          <span className="md:py-0.5 md:text-foreground">{ended}</span>
          {took !== null && <span className="md:py-0.5">{took}</span>}
        </span>
        <span className="block text-xs max-md:mt-1.5 md:py-0.5 md:text-right">
          {isAlone && only ? (
            <ViewRun run={only} />
          ) : (
            <button
              type="button"
              aria-expanded={showsRuns}
              className="inline-flex items-center gap-1 rounded-sm text-primary outline-none hover:underline focus-visible:ring-[3px] focus-visible:ring-ring/50"
              onClick={() => setShowsRuns(!showsRuns)}
            >
              {showsRuns ? "Collapse" : "Show runs"}
              <ChevronRightIcon
                className={cn(
                  "size-3 transition-transform",
                  showsRuns && "rotate-90",
                )}
              />
            </button>
          )}
        </span>
      </div>
      {showsRuns && (
        <ul className="mt-3 rounded-lg bg-muted/50 px-4 md:ml-[8.5rem]">
          {runs.map((run) => (
            <li
              key={run.id}
              className="flex items-center justify-between gap-4 border-b border-border/70 py-2 text-xs last:border-b-0"
            >
              <LongText label="Run">{run.name}</LongText>
              <ViewRun run={run} />
            </li>
          ))}
          {more > 0 && (
            <li className="py-2 text-xs text-muted-foreground">
              And {inFull(more)} more, which began at the same moment.
            </li>
          )}
        </ul>
      )}
      {isOpen && opens && (
        <ContentDialog
          title={opens.title}
          below={`${stepName} · ${ended} ${zone.split(" ")[0]}`}
          icon={icon}
          address={`${contentAddress}?${new URLSearchParams(
            opens.lines.map(({ runId, place }) => [
              "line",
              `${runId}.${place}`,
            ]),
          )}`}
          run={isAlone && only ? <ViewRun run={only} /> : null}
          onClose={() => setIsOpen(false)}
          onFailed={() => setIsOpen(false)}
        />
      )}
    </li>
  );
}

function ViewRun({ run }: { run: StepLineView["runs"][number] }) {
  const query = useSearchParams().toString();
  const path = usePathname();
  if (run.isGone) {
    return <span className="text-muted-foreground">Run deleted</span>;
  }
  return (
    <Link
      href={addressOfRun(run.id, query ? `${path}?${query}` : path)}
      prefetch={false}
      className="inline-flex shrink-0 items-center gap-1 text-primary hover:underline"
    >
      View run
      <ArrowUpRightIcon className="size-3" />
    </Link>
  );
}
