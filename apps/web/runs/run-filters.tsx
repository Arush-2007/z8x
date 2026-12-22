import Link from "next/link";
import { Button } from "../components/ui/button";
import { cn } from "../lib/utils";
import { addressOf, type RunFilter } from "./run-address";
import { STATUS_NAMES, STATUSES } from "./words";
import { WorkflowFilter } from "./workflow-filter";

/** The filters are in the address, so a reload keeps them. */
export function RunFilters({
  filter,
  workflows,
}: {
  filter: RunFilter;
  workflows: { id: string; name: string }[];
}) {
  return (
    <div className="flex flex-wrap items-center gap-3 rounded-3xl border border-border/70 bg-card/85 px-4 py-3 shadow-sm">
      <nav aria-label="Status" className="flex flex-wrap items-center gap-1.5">
        {[null, ...STATUSES].map((status) => {
          const isActive = filter.status === status;
          return (
            <Button
              key={status}
              asChild
              size="sm"
              variant={isActive ? "default" : "ghost"}
              className={cn(
                "h-9 rounded-full px-3",
                !isActive && "text-muted-foreground",
              )}
            >
              <Link
                href={addressOf({ ...filter, status })}
                aria-current={isActive ? "true" : undefined}
                scroll={false}
              >
                {status ? STATUS_NAMES[status] : "All"}
              </Link>
            </Button>
          );
        })}
      </nav>
      <WorkflowFilter filter={filter} workflows={workflows} />
    </div>
  );
}
