import type {
  KeptBecause,
  RunProgress,
  RunStatus,
  StoppedBecause,
} from "@z8x/adapters/postgres";

export const STATUS_NAMES: Record<RunStatus, string> = {
  queued: "Queued",
  running: "Running",
  waiting: "Waiting",
  paused: "Paused",
  kept: "Kept",
  succeeded: "Success",
  done_with_errors: "Done with errors",
  failed: "Failed",
  stopped: "Stopped",
};

/** In the order of the filter. */
export const STATUSES = Object.keys(STATUS_NAMES) as RunStatus[];

export const isOver = (status: RunStatus) =>
  status === "succeeded" ||
  status === "done_with_errors" ||
  status === "failed" ||
  status === "stopped";

const STOPPED_BECAUSE: Record<StoppedBecause, string> = {
  closed: "The workflow was closed.",
  person: "The workflow is paused.",
  failures: "The workflow paused itself after ten failures in a row.",
  unpaid: "The plan has ended.",
};

const KEPT_BECAUSE: Record<KeptBecause, string> = {
  failures: "the workflow was paused after ten failures in a row",
  unpaid: "the plan had ended",
  limit: "the runs of the month were used up",
};

/** Whether it may change by itself. A kept event waits for a person. */
export const isGoingOn = (status: RunStatus) =>
  !isOver(status) && status !== "kept";

/** Why a run does not go on, or null if the queue does not hold it. */
export function whyHeld({
  status,
  held,
}: Pick<RunProgress, "status" | "held">): string | null {
  if (status === "kept") {
    return "This event waits until someone runs or discards it.";
  }
  if (!held) return null;
  return `${STOPPED_BECAUSE[held]} This run goes on when ${held === "unpaid" ? "it is renewed" : "someone resumes it"}.`;
}

/** What to know about a run that an event would start, or would have started. */
export function eventNote({
  status,
  held,
  keptBecause,
  isLost,
  startedAt,
}: Pick<
  RunProgress,
  "status" | "held" | "keptBecause" | "isLost" | "startedAt"
>): string | null {
  if (!keptBecause) return null;
  if (status === "stopped" && !startedAt) {
    return "This event was discarded before it ran.";
  }
  if (status !== "kept") return null;
  const arrived = `This event arrived while ${KEPT_BECAUSE[keptBecause]}, so it was kept.`;
  if (isLost) {
    return `${arrived} The step that it would start no longer exists, so it can only be discarded.`;
  }
  if (held) {
    return `${arrived} ${STOPPED_BECAUSE[held]} You can run it when the workflow goes on again.`;
  }
  return `${arrived} It does not run by itself. If you run it, it uses the version that is live now and counts as a run of this month.`;
}
