import type { RunStatus } from "@z8x/adapters/postgres";
import {
  CheckCircle2Icon,
  CircleAlertIcon,
  CirclePauseIcon,
  CircleStopIcon,
  ClockIcon,
  Loader2Icon,
  XCircleIcon,
} from "lucide-react";
import type { StepLine } from "./run-view";

export function RunStatusIcon({ status }: { status: RunStatus }) {
  switch (status) {
    case "succeeded":
      return <CheckCircle2Icon className="size-5 shrink-0 text-green-600" />;
    case "done_with_errors":
      return <CircleAlertIcon className="size-5 shrink-0 text-amber-600" />;
    case "failed":
      return <XCircleIcon className="size-5 shrink-0 text-red-600" />;
    case "running":
      return (
        <Loader2Icon className="size-5 shrink-0 animate-spin text-blue-600" />
      );
    case "paused":
      return <CirclePauseIcon className="size-5 shrink-0 text-amber-600" />;
    case "stopped":
      return (
        <CircleStopIcon className="size-5 shrink-0 text-muted-foreground" />
      );
    default:
      return <ClockIcon className="size-5 shrink-0 text-muted-foreground" />;
  }
}

/** A step looks like a run that is in the same state. */
export function StepStatusIcon({
  step: { state, hasFailedItems },
  isRunOver,
}: {
  step: StepLine;
  isRunOver: boolean;
}) {
  return <RunStatusIcon status={statusOf()} />;

  function statusOf(): RunStatus {
    if (state === "success") return "succeeded";
    if (state === "error")
      return hasFailedItems ? "done_with_errors" : "failed";
    if (state === "loading") return "running";
    return isRunOver ? "stopped" : "waiting";
  }
}
