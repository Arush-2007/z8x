import type {
  InFlight,
  ItemBranches,
  ItemOrigins,
  ResourceChange,
  SavedError,
  SavedOutput,
} from "./items";
import type { Json, JsonObject } from "./json";
import type { PublishedWorkflow } from "./workflow";

/** `item_index` of the row that stands for a whole step, not one of its items. */
export const WHOLE_STEP = -1;

export interface ClaimRequest {
  workerId: string;
  /** How many more runs this worker has room for. */
  atMost: number;
  runsAtOncePerWorkspace: number;
  /** For workflows that do not set their own number in `runs_at_once`. */
  runsAtOncePerWorkflow: number;
  /** After this long without a save, another worker may take the run. */
  claimForMs: number;
}

/** Proof that a worker holds a run. Every later call needs it. */
export interface RunClaim {
  workspaceId: string;
  runId: string;
  workerId: string;
  /** Resuming a workflow can move a run to another one, which ends the claim. */
  workflowVersionId: string;
}

export interface ClaimedRun extends RunClaim {
  workflowId: string;
  /**
   * How many times a worker has taken the run since it last saved a step or
   * paused, with this time.
   */
  attempts: number;
  /** A person asked it to stop, and the worker that had it did not get to it. */
  stopRequested: boolean;
}

export interface SavedStep {
  stepId: string;
  /** `WHOLE_STEP`, or the item's place when something is sent for each item. */
  itemIndex: number;
  /**
   * `waiting` is a step that asked to wait, or asked a person. With an `error`,
   * it is a step or item that will be tried again, or, if the error is `unknown`,
   * one that may have been sent and needs a person to say. Only a waiting row is
   * ever replaced.
   */
  status: "succeeded" | "failed" | "skipped" | "waiting";
  output: SavedOutput | null;
  /** Covers every item, even when `output` is only a sample. */
  origins: ItemOrigins | null;
  /**
   * Covers every item too, so a resumed run knows where each one goes. Null when
   * the node has no branches.
   */
  branches: ItemBranches | null;
  attempts: number;
  /** On a step that succeeded, it means that some of its items failed. */
  error: SavedError | null;
  /** Only for a failed step: its settings with every reference filled in. */
  failedSettings: JsonObject | null;
  /** Null for a skipped step. */
  startedAt: Date | null;
  /** Null for a skipped step, and while a step waits. */
  finishedAt: Date | null;
  /** What the step last asked to wait for. It stays when the step goes on. */
  waitedFor?: "time" | "person" | null;
}

export interface LoadedRun {
  /** Null when the caller said it already holds this version. */
  workflow: PublishedWorkflow | null;
  /** The items the run starts with. After a split, the one item it continues. */
  triggerData: JsonObject[];
  /** The workspace's own, such as `Asia/Kolkata`. */
  timeZone: string;
  parentRunId: string | null;
  /** The trigger that started the run, or the split step it continues from. */
  startStepId: string;
  /** Null unless the run was made by a split. */
  split: {
    /** Which item of the split step this run continues. */
    itemIndex: number;
    /**
     * The steps of the parent run and its own parents, with the split step and
     * the trigger among them. References to them follow origins from
     * `[startStepId, itemIndex]`. An output that no step refers to is left out.
     */
    earlierSteps: SavedStep[];
  } | null;
  depth: number;
  /** Time spent working so far, over every attempt. */
  activeMs: number;
  /** Set when an earlier worker died while sending: its outcome is unknown. */
  inFlight: InFlight | null;
  /**
   * Without the outputs of single items that no step refers to. They can be far
   * more than fits into memory.
   */
  steps: SavedStep[];
  /** The latest question put to a person, once answered or expired. */
  approval: ApprovalAnswer | null;
}

export interface ApprovalAnswer {
  stepId: string;
  answer: "approved" | "rejected" | "expired";
  /** What the person approved, with their changes. Null if they did not. */
  edits: Json;
}

/** Everything one save writes. All of it is written, or none of it. */
export interface RunSave {
  steps: SavedStep[];
  /** What is about to be sent. Null once its outcome is known. */
  inFlight: InFlight | null;
  remember: { stepId: string; keys: string[] }[];
  changes: ResourceChange[];
  /** Cost of paid steps since the last save, in US dollars. */
  costUsd: number;
  /** Time spent working since the last save. The store adds it to the run. */
  activeMs: number;
}

/** Gives the run up without ending it. */
export type RunPause =
  | { status: "queued"; wakeAt: Date }
  | { status: "waiting"; wakeAt: Date }
  | {
      status: "waiting";
      ask: { stepId: string; content: Json; expiresAt: Date };
    }
  /** Stays put until a person acts, such as signing in again. */
  | { status: "paused" };

export interface RunEnd {
  /**
   * `done_with_errors`: some items failed. The others went on to the end, or no
   * step had anything left to do for them.
   */
  status: "succeeded" | "done_with_errors" | "failed" | "stopped";
  /** Runs that continue one item each after a split. */
  split: {
    /** The split step. The run goes on with the steps after it. */
    startStepId: string;
    /** Which item of the split step the run continues. */
    itemIndex: number;
    triggerData: JsonObject[];
    duplicateKey: string;
  }[];
}

export interface SaveAnswer {
  /** False when another worker has taken the run. Nothing was saved: let go of it. */
  held: boolean;
  stopRequested: boolean;
}

/**
 * The queue and the step results. They share one contract because a save must
 * update both in a single statement.
 */
export interface RunStore {
  /**
   * Calls back when a run may be ready to claim. It only saves time: a call can
   * be missed, for example while the connection is down, so keep looking for due
   * runs every second as well.
   */
  onWork(callback: () => void): Promise<{ close(): Promise<void> }>;

  /** Takes the next runs that are due, in fair turns between workspaces. */
  claimRuns(request: ClaimRequest): Promise<ClaimedRun[]>;

  /**
   * Null when this worker does not hold the run any more. A run that will only be
   * ended is loaded without outputs, so that nothing in it can prevent that.
   */
  loadRun(
    claim: RunClaim,
    options: { withWorkflow: boolean; withOutputs: boolean },
  ): Promise<LoadedRun | null>;

  /** Saves results and renews the claim, or gives the run up when `pause` is set. */
  saveResults(
    claim: RunClaim,
    save: RunSave,
    next: { claimForMs: number } | { pause: RunPause },
  ): Promise<SaveAnswer>;

  /** Saves the last results and ends the run. */
  finishRun(claim: RunClaim, save: RunSave, end: RunEnd): Promise<SaveAnswer>;
}
