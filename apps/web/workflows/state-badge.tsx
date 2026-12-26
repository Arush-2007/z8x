import type { ListedWorkflow } from "@z8x/adapters/postgres";
import { LockIcon } from "lucide-react";
import { cn } from "../lib/utils";

const AMBER = "bg-amber-500/15 text-amber-800 dark:text-amber-400";
const GREEN = "bg-green-500/10 text-green-800 dark:text-green-400";
const GREY = "bg-muted text-muted-foreground";

/** Whether events start the workflow now, and if not, why. */
export function StateBadge({
  isPublished,
  stopped,
}: Pick<ListedWorkflow, "isPublished" | "stopped">) {
  const [name, look] =
    stopped === "closed"
      ? ["Closed", GREY]
      : !isPublished
        ? ["Not published", GREY]
        : stopped === "unpaid"
          ? ["Plan ended", AMBER]
          : stopped
            ? ["Paused", AMBER]
            : ["Active", GREEN];
  return (
    <span
      className={cn(
        "flex shrink-0 items-center gap-1.5 rounded-full px-2.5 py-1 text-xs font-medium",
        look,
      )}
    >
      {stopped === "closed" ? (
        <LockIcon aria-hidden="true" className="size-3" />
      ) : (
        <span aria-hidden="true" className="size-1.5 rounded-full bg-current" />
      )}
      {name}
    </span>
  );
}
