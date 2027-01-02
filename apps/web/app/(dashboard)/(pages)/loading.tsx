import { Card } from "../../../components/ui/card";
import { Skeleton } from "../../../components/ui/skeleton";

const ROWS = ["a", "b", "c", "d", "e"];

/**
 * Shows as soon as somebody clicks a link, until the page is there. The answer has
 * begun by then, so a page that calls `notFound` answers 200 and not 404. People
 * see the same “Page not found”.
 */
export default function Loading() {
  return (
    <div
      role="status"
      aria-label="Loading"
      className="mx-auto flex w-full max-w-5xl flex-col gap-y-6"
    >
      <div className="rounded-3xl border border-border/70 bg-card/90 px-6 py-5 shadow-sm">
        <Skeleton className="h-8 w-44 rounded-lg" />
        <Skeleton className="mt-1 h-5 w-72 max-w-full rounded-lg" />
      </div>
      <div className="flex flex-col gap-y-3.5">
        {ROWS.map((row) => (
          <Card
            key={row}
            className="flex-row items-center gap-3 rounded-2xl border-border/70 p-4 shadow-sm"
          >
            <Skeleton className="size-9 shrink-0 rounded-xl" />
            <div className="min-w-0 flex-1 space-y-1">
              <Skeleton className="h-5 w-48 max-w-full" />
              <Skeleton className="h-4 w-72 max-w-full" />
            </div>
          </Card>
        ))}
      </div>
    </div>
  );
}
