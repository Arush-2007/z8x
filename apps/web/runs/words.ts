import type { Held, RunStatus } from "@z8x/adapters/postgres";

export const STATUS_NAMES: Record<RunStatus, string> = {
  queued: "Queued",
  running: "Running",
  waiting: "Waiting",
  paused: "Paused",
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

/** Why a run stays in the queue. */
export const HELD_BECAUSE: Record<Held, string> = {
  person: "The workflow is paused. This run starts when someone resumes it.",
  failures:
    "The workflow paused itself after ten failures in a row. This run starts when someone resumes it.",
  unpaid: "The plan has ended. This run starts when it is renewed.",
};
