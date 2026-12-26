"use client";

import { ArrowUpRightIcon } from "lucide-react";
import { useState } from "react";
import { LongText } from "../components/long-text";
import { Button } from "../components/ui/button";
import { cn } from "../lib/utils";
import { inFull } from "./numbers";
import { Section } from "./section";
import { useChosen } from "./use-chosen";
import type { ReasonView } from "./view";

const SHOWN_AT_FIRST = 5;

/** What went wrong, each reason once. */
export function Reasons({
  reasons,
  failed,
}: {
  reasons: ReasonView[];
  /** How many runs failed. */
  failed: number;
}) {
  const [ways, setWays] = useChosen("way");
  const [showsAll, setShowsAll] = useState(false);
  const most = reasons[0]?.times ?? 1;
  const shown = showsAll ? reasons : reasons.slice(0, SHOWN_AT_FIRST);

  const showStep = (way: string[]) => {
    const steps = way.map((one) => `${one.split(".")[0]}.`);
    setWays([
      ...ways.filter((one) => !steps.some((step) => one.startsWith(step))),
      ...way,
    ]);
    document.getElementById("steps")?.scrollIntoView({ behavior: "smooth" });
  };

  return (
    <Section
      title="What went wrong"
      side={
        <p
          className={cn(
            "text-xs",
            failed > 0
              ? "text-red-700 dark:text-red-400"
              : "text-muted-foreground",
          )}
        >
          {failed === 1 ? "1 failed run" : `${inFull(failed)} failed runs`}
        </p>
      }
    >
      {reasons.length === 0 ? (
        <p className="border-t px-5 py-6 text-center text-sm text-muted-foreground">
          No failed runs in this period.
        </p>
      ) : (
        <>
          <div
            aria-hidden="true"
            className="hidden grid-cols-[minmax(0,3fr)_minmax(0,2fr)_8rem] gap-x-4 border-y bg-muted/60 px-5 py-2.5 text-xs text-muted-foreground md:grid"
          >
            <span>Reason</span>
            <span>Node</span>
            <span className="text-right">Times</span>
          </div>
          <ul className="px-5 max-md:border-t">
            {shown.map(({ reason, step, times, wentOn, way, branch }) => (
              <li
                key={`${step} ${reason}`}
                className="grid grid-cols-[minmax(0,1fr)_auto] items-center gap-x-4 gap-y-1 border-b border-border/70 py-3 text-sm last:border-b-0 md:grid-cols-[minmax(0,3fr)_minmax(0,2fr)_8rem]"
              >
                <LongText label="Reason">{reason}</LongText>
                <div className="flex min-w-0 items-center justify-between gap-3 text-xs text-muted-foreground max-md:order-last max-md:col-span-2">
                  <LongText label="Name">{step}</LongText>
                  {branch !== null && (
                    <button
                      type="button"
                      className="flex max-w-40 shrink-0 items-center gap-1 text-primary hover:underline"
                      onClick={() => showStep(way)}
                    >
                      <span className="break-words">Show {branch}</span>
                      <ArrowUpRightIcon className="size-3" />
                    </button>
                  )}
                </div>
                <span
                  className={cn(
                    "flex items-center justify-end gap-4 font-medium tabular-nums",
                    wentOn
                      ? "text-amber-800 dark:text-amber-400"
                      : "text-red-700 dark:text-red-400",
                  )}
                >
                  <span
                    aria-hidden="true"
                    className="hidden h-1 w-16 overflow-hidden rounded-full bg-muted-foreground/20 md:block"
                  >
                    <span
                      className={cn(
                        "block h-full min-w-1 rounded-full",
                        wentOn ? "bg-amber-500" : "bg-red-500",
                      )}
                      style={{ width: `${(times / most) * 100}%` }}
                    />
                  </span>
                  {inFull(times)}
                  <span className="sr-only">
                    {times === 1 ? " time" : " times"}
                    {wentOn && ", and the workflow went on"}
                  </span>
                </span>
              </li>
            ))}
          </ul>
          {shown.length < reasons.length && (
            <div className="border-t px-5 py-2">
              <Button
                variant="ghost"
                size="sm"
                onClick={() => setShowsAll(true)}
              >
                Show {reasons.length - shown.length} more
              </Button>
            </div>
          )}
        </>
      )}
    </Section>
  );
}
