import { CircleCheckIcon, CircleXIcon, ClockIcon } from "lucide-react";
import { cn } from "../lib/utils";
import { inFull } from "./numbers";

const RADIUS = 42;
const AROUND = 2 * Math.PI * RADIUS;

/** One decimal, and 100 only if really every run worked. */
export const percentOf = (worked: number, all: number) =>
  `${Math.floor((worked / all) * 1000) / 10}%`;

/** How many runs or emails worked. Those that go on are not in the circle. */
export function RunCircle({
  worked,
  failed,
  open = 0,
  counted = "runs",
}: {
  worked: number;
  failed: number;
  open?: number;
  /** Such as “emails”. */
  counted?: string;
}) {
  const all = worked + failed;
  return (
    <section
      aria-label={`How many ${counted} worked`}
      className="flex flex-wrap items-center justify-center gap-x-6 gap-y-4 rounded-2xl border border-border/80 bg-card px-5 py-4 shadow-sm"
    >
      <div className="relative size-26 shrink-0">
        <svg
          viewBox="0 0 100 100"
          className="size-full -rotate-90"
          aria-hidden="true"
        >
          <circle
            cx="50"
            cy="50"
            r={RADIUS}
            fill="none"
            strokeWidth="9"
            className={all > 0 ? "stroke-red-500" : "stroke-muted"}
          />
          {worked > 0 && (
            <circle
              cx="50"
              cy="50"
              r={RADIUS}
              fill="none"
              strokeWidth="9"
              strokeDasharray={`${(worked / all) * AROUND} ${AROUND}`}
              className="stroke-primary"
            />
          )}
        </svg>
        <div className="absolute inset-0 flex flex-col items-center justify-center">
          {all > 0 ? (
            <>
              <span
                className={cn(
                  "text-xl font-semibold tabular-nums tracking-tight",
                  worked === 0 && "text-red-700 dark:text-red-400",
                )}
              >
                {percentOf(worked, all)}
              </span>
              <span className="text-xs text-muted-foreground">Worked</span>
            </>
          ) : (
            <ClockIcon className="size-6 text-muted-foreground" />
          )}
        </div>
      </div>
      <dl className="min-w-36 flex-1 text-sm">
        <div className="flex items-baseline justify-between border-b pb-2">
          <dt className="font-semibold">Total {counted}</dt>
          <dd className="text-xl font-semibold tabular-nums">{inFull(all)}</dd>
        </div>
        <div className="flex items-center justify-between pt-2.5">
          <dt className="flex items-center gap-2 text-muted-foreground">
            <CircleCheckIcon className="size-4 text-primary" />
            Worked
          </dt>
          <dd className="font-medium tabular-nums">{inFull(worked)}</dd>
        </div>
        <div className="flex items-center justify-between pt-2">
          <dt className="flex items-center gap-2 text-muted-foreground">
            <CircleXIcon className="size-4 text-red-500" />
            Failed
          </dt>
          <dd className="font-medium tabular-nums">{inFull(failed)}</dd>
        </div>
        {open > 0 && (
          <div className="pt-2 text-xs text-muted-foreground">
            {inFull(open)} not finished yet
          </div>
        )}
      </dl>
    </section>
  );
}
