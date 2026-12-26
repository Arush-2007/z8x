import { TimerIcon } from "lucide-react";
import type { ReactNode } from "react";
import { LongText } from "../components/long-text";
import type { DashboardView } from "./view";

/** How long the runs worked. Waiting is not work, so it has a line of its own. */
export function RunTime({
  time: { average, longest, total, waiting, slowest },
  icons,
}: Pick<DashboardView, "time"> & { icons: Record<string, ReactNode> }) {
  return (
    <section
      aria-label="Run time"
      className="flex min-w-0 flex-col rounded-2xl border border-border/80 bg-card px-5 py-4 shadow-sm"
    >
      <div className="flex items-center justify-between">
        <h2 className="font-semibold">Run time</h2>
        <TimerIcon className="size-4 text-muted-foreground" />
      </div>
      <p className="mt-4 flex flex-wrap items-baseline gap-x-3">
        <span className="text-2xl font-semibold tabular-nums tracking-tight">
          {average}
        </span>
        <span className="text-xs text-muted-foreground">average per run</span>
      </p>
      <dl className="mt-3 space-y-2.5 text-sm">
        {[
          ...(waiting ? [["Waiting, on average", waiting]] : []),
          ["Longest run", longest],
          ["Total run time", total],
        ].map(([name, value]) => (
          <div key={name} className="flex justify-between gap-3">
            <dt className="text-muted-foreground">{name}</dt>
            <dd className="font-medium tabular-nums">{value}</dd>
          </div>
        ))}
      </dl>
      {slowest && (
        <div className="mt-auto pt-4">
          <div className="flex items-center gap-3 border-t pt-4">
            <span className="flex size-8 shrink-0 items-center justify-center rounded-lg bg-primary/10">
              {icons[slowest.stepId]}
            </span>
            <div className="min-w-0 flex-1">
              <p className="text-xs text-muted-foreground">Slowest step</p>
              <p className="text-sm font-medium">
                <LongText label="Name">{slowest.name}</LongText>
              </p>
            </div>
            <p className="shrink-0 text-xs text-muted-foreground tabular-nums">
              {slowest.time} avg.
            </p>
          </div>
        </div>
      )}
    </section>
  );
}
