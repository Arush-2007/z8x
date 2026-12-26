import { UsersIcon } from "lucide-react";
import type { ReactNode } from "react";
import type { DashboardView } from "./view";

/** What the workflow did, in at most four numbers. */
export function Results({
  results,
  icons,
}: Pick<DashboardView, "results"> & { icons: Record<string, ReactNode> }) {
  return (
    <section
      aria-label="Workflow results"
      className="min-w-0 rounded-2xl border border-border/80 bg-card px-5 py-4 shadow-sm"
    >
      <h2 className="font-semibold">Workflow results</h2>
      {results.length === 0 ? (
        <p className="mt-4 text-sm text-muted-foreground">
          Its steps send and write nothing, so there is nothing to count.
        </p>
      ) : (
        <dl className="mt-4 grid grid-cols-2 gap-x-4 gap-y-4 sm:flex sm:divide-x">
          {results.map(({ stepId, number, words, isPeople }) => (
            <div
              key={words}
              className="flex min-w-0 flex-1 flex-col-reverse sm:not-first:pl-4"
            >
              <dt className="mt-1 text-sm text-muted-foreground first-letter:uppercase">
                {words}
              </dt>
              <dd className="flex items-center gap-2.5 text-2xl font-semibold tabular-nums tracking-tight">
                {isPeople ? (
                  <UsersIcon className="size-4.5 shrink-0 text-primary" />
                ) : (
                  icons[stepId]
                )}
                {number}
              </dd>
            </div>
          ))}
        </dl>
      )}
    </section>
  );
}
