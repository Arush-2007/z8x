import { cn } from "../lib/utils";
import { inFull } from "./numbers";
import { CHART_TITLES } from "./period";
import type { DashboardView } from "./view";

const LABELS = 8;

/** Red has stripes too, for people who cannot tell the colours apart. */
const STRIPES =
  "bg-red-500 bg-[repeating-linear-gradient(135deg,transparent_0_3px,rgb(255_255_255/0.45)_3px_4.5px)]";

/** Up to four steps of 1, 2 or 5 and so on, so that every line has a whole number. */
export function linesUpTo(most: number): number[] {
  const least = Math.max(1, most / 4);
  const size = 10 ** Math.floor(Math.log10(least));
  const step =
    [1, 2, 5, 10].map((one) => one * size).find((one) => one >= least) ?? least;
  const count = Math.max(1, Math.ceil(most / step));
  return Array.from({ length: count + 1 }, (_, index) => index * step);
}

export function RunsChart({
  bars,
  unit,
  days,
  worked,
  failed,
  isNew,
}: Pick<DashboardView, "bars" | "unit" | "worked" | "failed"> & {
  /** Such as “25 Nov – 24 Dec”. */
  days: string;
  /** The workflow has never run. */
  isNew: boolean;
}) {
  const lines = linesUpTo(
    Math.max(...bars.map((bar) => bar.worked + bar.failed)),
  );
  const top = lines.at(-1) ?? 1;
  const heightOf = (runs: number) => `${(runs / top) * 100}%`;
  const every = Math.ceil(bars.length / LABELS);
  return (
    <section
      aria-label={CHART_TITLES[unit]}
      className="flex min-w-0 flex-col rounded-2xl border border-border/80 bg-card px-5 py-4 shadow-sm"
    >
      <div className="flex flex-wrap items-start justify-between gap-x-4 gap-y-1">
        <div>
          <h2 className="font-semibold">{CHART_TITLES[unit]}</h2>
          <p className="text-xs text-muted-foreground">{days}</p>
        </div>
        <ul className="flex flex-wrap gap-x-4 gap-y-1 pt-1 text-xs">
          <li className="flex items-center gap-1.5">
            <span className="size-2.5 rounded-[2px] bg-primary" />
            {inFull(worked)} successful
          </li>
          <li className="flex items-center gap-1.5">
            <span className={cn("size-2.5 rounded-[2px]", STRIPES)} />
            {inFull(failed)} failed
          </li>
        </ul>
      </div>

      <div className="mt-4 flex min-h-44 flex-1 gap-2">
        <div
          aria-hidden="true"
          className="relative w-7 shrink-0 text-right text-[11px] text-muted-foreground tabular-nums"
        >
          {lines.map((line) => (
            <span
              key={line}
              className="absolute right-0 translate-y-1/2 leading-none"
              style={{ bottom: heightOf(line) }}
            >
              {inFull(line)}
            </span>
          ))}
        </div>
        <div className="relative min-w-0 flex-1">
          {lines.map((line) => (
            <span
              key={line}
              className="absolute inset-x-0 border-t border-border/80"
              style={{ bottom: heightOf(line) }}
            />
          ))}
          {worked + failed === 0 && (
            <p className="absolute inset-0 z-10 m-auto h-fit w-fit rounded-md bg-card px-3 py-2 text-center text-sm text-muted-foreground">
              {isNew
                ? "Waiting for the first run. Test runs are not counted."
                : "No finished runs in this period."}
            </p>
          )}
          <div aria-hidden="true" className="absolute inset-0 flex">
            {bars.map((bar, index) => (
              <div
                key={bar.at}
                className="group relative flex min-w-0 flex-1 flex-col items-center justify-end hover:bg-accent/60"
              >
                {bar.failed > 0 && (
                  <span
                    className={cn("w-3/4 max-w-6 rounded-t-[3px]", STRIPES)}
                    style={{ height: heightOf(bar.failed) }}
                  />
                )}
                {bar.worked > 0 && (
                  <span
                    className={cn(
                      "w-3/4 max-w-6 bg-primary",
                      bar.failed > 0
                        ? "border-t-2 border-card"
                        : "rounded-t-[3px]",
                    )}
                    style={{ height: heightOf(bar.worked) }}
                  />
                )}
                <div
                  className={cn(
                    "pointer-events-none absolute bottom-full z-10 mb-1 hidden w-max rounded-md border bg-popover px-2.5 py-1.5 text-xs shadow-md group-hover:block",
                    index < bars.length / 3 && "left-0",
                    index > (bars.length * 2) / 3 && "right-0",
                  )}
                >
                  <p className="font-medium">{bar.name}</p>
                  <p>{inFull(bar.worked)} successful</p>
                  <p>{inFull(bar.failed)} failed</p>
                </div>
              </div>
            ))}
          </div>
        </div>
      </div>
      <div
        aria-hidden="true"
        className="mt-2 ml-9 flex text-[11px] text-muted-foreground"
      >
        {bars.map(({ at, label }, index) => (
          <span key={at} className="relative h-4 min-w-0 flex-1">
            {index % every === 0 && (
              <span
                className={cn(
                  "absolute left-1/2 -translate-x-1/2 whitespace-nowrap",
                  bars.length > LABELS &&
                    index % (2 * every) !== 0 &&
                    "max-sm:hidden",
                )}
              >
                {label}
              </span>
            )}
          </span>
        ))}
      </div>
      <table className="sr-only">
        <caption>{CHART_TITLES[unit]}</caption>
        <thead>
          <tr>
            <th>Time</th>
            <th>Successful</th>
            <th>Failed</th>
          </tr>
        </thead>
        <tbody>
          {bars
            .filter(({ worked, failed }) => worked + failed > 0)
            .map(({ at, name, worked, failed }) => (
              <tr key={at}>
                <th>{name}</th>
                <td>{worked}</td>
                <td>{failed}</td>
              </tr>
            ))}
        </tbody>
      </table>
    </section>
  );
}
