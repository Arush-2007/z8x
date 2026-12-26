"use client";

import { CornerDownRightIcon, GitBranchIcon, SearchIcon } from "lucide-react";
import { type ReactNode, useState } from "react";
import { LongText } from "../components/long-text";
import { Input } from "../components/ui/input";
import {
  Popover,
  PopoverContent,
  PopoverTrigger,
} from "../components/ui/popover";
import { cn } from "../lib/utils";
import { inFull } from "./numbers";
import { Section } from "./section";
import { useChosen } from "./use-chosen";
import type { StepView } from "./view";

/** More than these are easier to find by their name. */
const TABS_WITHOUT_SEARCH = 6;

const COLUMNS =
  "md:grid md:grid-cols-[minmax(0,2.4fr)_4rem_4.5rem_minmax(0,1.6fr)_minmax(0,2fr)] md:items-center md:gap-x-4";

/**
 * One row for each step. Of a step with branches, only the steps of the chosen
 * branch are shown, also inside another branch.
 */
export function StepsTable({
  steps,
  goneSteps,
  stepCount,
  icons,
}: {
  steps: StepView[];
  goneSteps: StepView[];
  stepCount: number;
  icons: Record<string, ReactNode>;
}) {
  return (
    <Section
      title="Workflow steps"
      side={
        <p className="text-xs text-muted-foreground">
          {stepCount === 1 ? "1 step" : `${inFull(stepCount)} steps`}
        </p>
      }
      id="steps"
    >
      <div
        aria-hidden="true"
        className={cn(
          "hidden border-y bg-muted/60 px-5 py-2.5 text-xs text-muted-foreground",
          COLUMNS,
        )}
      >
        <span>Node</span>
        <span>Ran</span>
        <span>Failed</span>
        <span>Avg. time</span>
        <span>Result</span>
      </div>
      <div className="px-5 pb-2 [--move-in:--spacing(4)] max-md:border-t sm:[--move-in:--spacing(7)]">
        {steps.length === 0 && (
          <p className="py-6 text-center text-sm text-muted-foreground">
            This workflow has no steps yet.
          </p>
        )}
        <Rows steps={steps} icons={icons} />
        {goneSteps.length > 0 && (
          <>
            <h3 className="border-t pt-4 pb-1 text-xs font-medium text-muted-foreground">
              No longer in the workflow
            </h3>
            <Rows steps={goneSteps} icons={icons} />
          </>
        )}
      </div>
    </Section>
  );
}

function Rows({
  steps,
  icons,
  depth = 0,
}: {
  steps: StepView[];
  icons: Record<string, ReactNode>;
  /** How many branches it is inside of. */
  depth?: number;
}) {
  return (
    <ul>
      {steps.map((step) => (
        <li key={step.id} className="border-b border-border/70 last:border-b-0">
          <Row step={step} icon={icons[step.id]} depth={depth} />
          {step.branches.some(({ steps }) => steps.length > 0) && (
            <Branches step={step} icons={icons} depth={depth} />
          )}
        </li>
      ))}
    </ul>
  );
}

/** Only the name moves in, so that the numbers stay under their headings. */
const movedIn = (depth: number) => ({
  paddingLeft: `calc(${Math.min(depth, DEEPEST)} * var(--move-in))`,
});
/** More would leave no room for the names. */
const DEEPEST = 4;

function Row({
  step,
  icon,
  depth,
}: {
  step: StepView;
  icon: ReactNode;
  depth: number;
}) {
  const { name, ran, failed, wentOn, time, share, result } = step;
  return (
    <div className={cn("py-3 text-sm", COLUMNS)} data-step={step.id}>
      <div className="flex min-w-0 items-center gap-3" style={movedIn(depth)}>
        {depth > 0 && (
          <CornerDownRightIcon className="-mr-1 size-4 shrink-0 text-muted-foreground/60" />
        )}
        <span className="flex size-8 shrink-0 items-center justify-center rounded-lg border bg-background">
          {icon}
        </span>
        <span className="min-w-0 font-medium">
          <LongText label="Name">{name}</LongText>
        </span>
      </div>
      {/* On a phone, the numbers stand in one line under the name. */}
      <div className="mt-1.5 flex flex-wrap items-center gap-x-4 gap-y-1 max-md:pl-11 max-md:text-xs md:contents">
        <span className="tabular-nums">
          {ran}
          <span className="text-muted-foreground md:sr-only"> runs</span>
        </span>
        <span
          className={cn(
            "w-fit rounded-md tabular-nums",
            failed === 0
              ? "text-muted-foreground"
              : cn("px-2 py-0.5 font-medium", wentOn ? AMBER : RED),
          )}
        >
          {inFull(failed)}
          <span className="md:sr-only"> failed</span>
        </span>
        <span className="flex items-center gap-3 tabular-nums">
          {time && (
            <>
              <span className="md:min-w-16">
                {time}
                {share === null && (
                  <span className="text-muted-foreground"> waiting</span>
                )}
                <span className="md:sr-only"> avg.</span>
              </span>
              {share !== null && (
                <span
                  aria-hidden="true"
                  className="hidden h-1 max-w-20 flex-1 overflow-hidden rounded-full bg-muted-foreground/20 lg:block"
                >
                  <span
                    className="block h-full min-w-1 rounded-full bg-primary"
                    style={{ width: `${share * 100}%` }}
                  />
                </span>
              )}
            </>
          )}
        </span>
        <span className="min-w-0 max-md:order-first max-md:basis-full max-md:text-muted-foreground">
          <LongText label="Result">{result}</LongText>
        </span>
      </div>
    </div>
  );
}

export const RED = "bg-red-500/10 text-red-700 dark:text-red-400";
export const AMBER = "bg-amber-500/15 text-amber-800 dark:text-amber-400";

function Branches({
  step,
  icons,
  depth,
}: {
  step: StepView;
  icons: Record<string, ReactNode>;
  depth: number;
}) {
  const [ways, setWays] = useChosen("way");
  const { branches } = step;
  const chosen =
    branches.find(({ id }) => ways.includes(`${step.id}.${id}`)) ?? branches[0];
  if (!chosen) return null;
  const choose = (id: string) =>
    setWays([
      ...ways.filter((way) => !way.startsWith(`${step.id}.`)),
      `${step.id}.${id}`,
    ]);
  return (
    <div>
      <div style={movedIn(depth)}>
        <div className="flex items-center gap-2 rounded-lg bg-muted/60 px-2 py-1.5">
          <span className="hidden items-center gap-1.5 px-2 text-xs text-muted-foreground sm:flex">
            <GitBranchIcon className="size-3.5" />
            Path
          </span>
          <div
            role="tablist"
            aria-label={`Paths of ${step.name}`}
            className="themed-scrollbar flex min-w-0 flex-1 gap-1 overflow-x-auto"
          >
            {branches.map(({ id, name, count, failed }) => (
              <button
                key={id}
                type="button"
                role="tab"
                aria-selected={id === chosen.id}
                // Brings it into view when it was chosen in the list.
                ref={(tab) => {
                  if (id === chosen.id) bringIntoView(tab);
                }}
                className={cn(
                  "flex shrink-0 items-center gap-1.5 rounded-md border-b-2 border-transparent px-3 py-1.5 text-xs whitespace-nowrap outline-none focus-visible:ring-[3px] focus-visible:ring-ring/50",
                  id === chosen.id
                    ? "border-primary bg-primary/10 font-medium text-primary"
                    : "hover:bg-accent",
                )}
                onClick={() => choose(id)}
              >
                {name} {count}
                {failed > 0 && (
                  <span className="text-red-700 dark:text-red-400">
                    <span className="sr-only">, failed </span>×{inFull(failed)}
                  </span>
                )}
              </button>
            ))}
          </div>
          {branches.length > TABS_WITHOUT_SEARCH && (
            <FindBranch branches={branches} onChoose={choose} />
          )}
        </div>
      </div>
      {chosen.steps.length > 0 ? (
        <Rows steps={chosen.steps} icons={icons} depth={depth + 1} />
      ) : (
        <p
          className="py-3 text-sm text-muted-foreground"
          style={movedIn(depth + 1)}
        >
          No steps on this path.
        </p>
      )}
    </div>
  );
}

/** Scrolls the row of tabs only, and never the page. */
function bringIntoView(tab: HTMLElement | null) {
  const row = tab?.parentElement;
  if (!tab || !row) return;
  const start = tab.offsetLeft - row.offsetLeft;
  const end = start + tab.offsetWidth;
  if (start < row.scrollLeft) row.scrollLeft = start;
  else if (end > row.scrollLeft + row.clientWidth)
    row.scrollLeft = end - row.clientWidth;
}

function FindBranch({
  branches,
  onChoose,
}: {
  branches: StepView["branches"];
  onChoose: (id: string) => void;
}) {
  const [isOpen, setIsOpen] = useState(false);
  const [typed, setTyped] = useState("");
  const wanted = typed.trim().toLowerCase();
  const found = branches.filter(({ name }) =>
    name.toLowerCase().includes(wanted),
  );
  return (
    <Popover
      open={isOpen}
      onOpenChange={(open) => {
        setIsOpen(open);
        setTyped("");
      }}
    >
      <PopoverTrigger className="flex shrink-0 items-center gap-1.5 rounded-md border bg-card px-2.5 py-1.5 text-xs hover:bg-accent">
        <SearchIcon className="size-3.5" />
        <span className="max-sm:sr-only">All paths</span>
      </PopoverTrigger>
      <PopoverContent align="end" className="w-64 p-2">
        <Input
          type="search"
          aria-label="Find a path"
          placeholder="Find a path"
          autoFocus
          value={typed}
          onChange={(event) => setTyped(event.target.value)}
        />
        <ul className="themed-scrollbar mt-2 max-h-64 overflow-y-auto">
          {found.map(({ id, name, count }) => (
            <li key={id}>
              <button
                type="button"
                className="flex w-full items-baseline justify-between gap-3 rounded-sm px-2 py-1.5 text-left text-sm hover:bg-accent"
                onClick={() => {
                  onChoose(id);
                  setIsOpen(false);
                }}
              >
                <span className="min-w-0 break-words">{name}</span>
                <span className="text-xs text-muted-foreground tabular-nums">
                  {count}
                </span>
              </button>
            </li>
          ))}
          {found.length === 0 && (
            <li className="px-2 py-3 text-center text-sm text-muted-foreground">
              No path fits “{typed.trim()}”.
            </li>
          )}
        </ul>
      </PopoverContent>
    </Popover>
  );
}
