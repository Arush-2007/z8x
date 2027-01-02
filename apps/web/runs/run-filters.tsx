import { XIcon } from "lucide-react";
import Link from "next/link";
import { LinkPending } from "../components/link-pending";
import { Button } from "../components/ui/button";
import { cn } from "../lib/utils";
import { addressOf, type RunFilter } from "./run-address";
import { STATUS_NAMES, STATUSES } from "./words";
import { WorkflowFilter } from "./workflow-filter";

/**
 * The filters are in the address, so a reload keeps them. Nothing is loaded ahead
 * for the links, because each time `KeepFresh` reads the page it would be again.
 */
export function RunFilters({
  filter,
  workflows,
  hasKept,
}: {
  filter: RunFilter;
  workflows: { id: string; name: string }[];
  /** Kept events are rare, so most of the time nobody needs their filter. */
  hasKept: boolean;
}) {
  const statuses = STATUSES.filter(
    (status) => status !== "kept" || hasKept || filter.status === "kept",
  );
  return (
    <div className="flex flex-wrap items-center gap-3 rounded-3xl border border-border/70 bg-card/85 px-4 py-3 shadow-sm">
      <nav aria-label="Status" className="flex flex-wrap items-center gap-1.5">
        {[null, ...statuses].map((status) => {
          const isActive = filter.status === status;
          return (
            <Button
              key={status}
              asChild
              size="sm"
              variant={isActive ? "default" : "ghost"}
              className={cn(
                "relative h-9 rounded-full px-3",
                !isActive && "text-muted-foreground",
              )}
            >
              <Link
                href={addressOf({ ...filter, status })}
                aria-current={isActive ? "true" : undefined}
                prefetch={false}
                scroll={false}
              >
                {status ? STATUS_NAMES[status] : "All"}
                <LinkPending />
              </Link>
            </Button>
          );
        })}
      </nav>
      {filter.parentRunId ? (
        <Button asChild size="sm" variant="secondary" className="rounded-full">
          <Link
            href={addressOf({ ...filter, parentRunId: null })}
            aria-label="Show the runs of other splits too"
            prefetch={false}
            scroll={false}
          >
            The runs of one split
            <XIcon className="size-4" />
          </Link>
        </Button>
      ) : null}
      <WorkflowFilter filter={filter} workflows={workflows} />
    </div>
  );
}
