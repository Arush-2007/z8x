import type {
  InFlight,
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
  runsAtOncePerWorkflow: number;
  /** After this long without a save, another worker may take the run. */
  claimForMs: number;
}

/** Proof that a worker holds a run. Every later call needs it. */
export interface RunClaim {
  workspaceId: string;
  runId: string;
  workerId: string;
}

export interface ClaimedRun extends RunClaim {
  workflowId: string;
  workflowVersionId: string;
}

export interface SavedStep {
  stepId: string;
  /** `WHOLE_STEP`, or the item's place when something is sent for each item. */
  itemIndex: number;
  /** `waiting` is a step that asked to wait, or asked a person. */
  status: "succeeded" | "failed" | "skipped" | "waiting";
  output: SavedOutput | null;
  origins: ItemOrigins | null;
  attempts: number;
  error: SavedError | null;
  /** Only for a failed step: its settings with every reference filled in. */
  failedSettings: JsonObject | null;
}

export interface LoadedRun {
  /** Null when the caller said it already holds this version. */
  workflow: PublishedWorkflow | null;
  triggerData: JsonObject[];
  parentRunId: string | null;
  startStepId: string;
  depth: number;
  attempts: number;
  /** Set when an earlier worker died while sending: its outcome is unknown. */
  inFlight: InFlight | null;
  steps: SavedStep[];
  /** The latest question put to a person, once answered or expired. */
  approval: ApprovalAnswer | null;
}

export interface ApprovalAnswer {
  stepId: string;
  answer: "approved" | "rejected" | "expired";
  /** The content as the person changed it, or null if they changed nothing. */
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
  status: "succeeded" | "failed" | "stopped";
  /** Runs that continue one item each after a split. */
  split: {
    startStepId: string;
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
  /** Takes the next runs that are due, in fair turns between workspaces. */
  claimRuns(request: ClaimRequest): Promise<ClaimedRun[]>;

  loadRun(
    claim: RunClaim,
    options: { withWorkflow: boolean },
  ): Promise<LoadedRun>;

  /** Saves results and renews the claim, or gives the run up when `pause` is set. */
  saveResults(
    claim: RunClaim,
    save: RunSave,
    next: { claimForMs: number } | { pause: RunPause },
  ): Promise<SaveAnswer>;

  /** Saves the last results and ends the run. */
  finishRun(claim: RunClaim, save: RunSave, end: RunEnd): Promise<SaveAnswer>;
}
