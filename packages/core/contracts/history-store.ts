import type { ItemBranches, ItemOrigins, SavedError } from "./items";
import type { JsonObject } from "./json";
import type { SavedStep } from "./run-store";
import type { PublishedWorkflow } from "./workflow";

/** A run whose history is not written as far as the run has come. */
export interface DueRun {
  workspaceId: string;
  runId: string;
  workflowVersionId: string;
}

/** A saved row of a step, without what it gave. */
export interface HistoryStep {
  /** The run that did it: this one, or one before the split. */
  runId: string;
  stepId: string;
  /** As in `SavedStep`. */
  itemIndex: number;
  status: SavedStep["status"];
  origins: ItemOrigins | null;
  branches: ItemBranches | null;
  error: SavedError | null;
  startedAt: Date | null;
  finishedAt: Date | null;
  waitedFor: "time" | "person" | null;
  /** The file with its output, if that is large. */
  file: string | null;
  /** A person said that it arrived, so nobody knows what the app gave back. */
  isAnswerLost: boolean;
  /** Its settings are saved with the references filled in. */
  hasFilledSettings: boolean;
}

export interface HistoryRun {
  /** Changes with every change of the run. */
  seen: string;
  hasEnded: boolean;
  finishedAt: Date | null;
  createdAt: Date;
  /** The numbers of versions: now, in its line so far, and when it began. */
  version: number;
  lineVersion: number;
  firstVersion: number | null;
  /** When it last went on with another version. */
  movedAt: Date | null;
  /** Null when the caller said it already holds this version. */
  workflow: PublishedWorkflow | null;
  startStepId: string;
  /** How many items the run began with. */
  started: number;
  /** Null unless the run was made by a split. */
  split: {
    itemIndex: number;
    /** What started the first run. That has no row. */
    trigger: { runId: string; stepId: string; started: number };
    earlierSteps: HistoryStep[];
  } | null;
  steps: HistoryStep[];
  /** Its line has the chosen value already. A name never changes. */
  isNamed: boolean;
  /** The lines that are there already. */
  written: Pick<ActionLine, "stepId" | "place">[];
}

/** One thing that a step did. It stays when the run is deleted, and never changes. */
export interface ActionLine {
  stepId: string;
  /**
   * Which line of the step in this run it is. A step that sends something has one
   * for each item, at the place of the item. Any other step has a single one, at
   * `WHOLE_STEP`, or one for each way that its items took, at the place of the
   * first item that took it. So exactly one line has a place of 0 or less, and
   * counting those tells how often the step ran.
   */
  place: number;
  /** The number of the version whose settings it used. */
  version: number;
  status: "succeeded" | "failed";
  /** The id of the branch. Null if the node has none. */
  way: string | null;
  /** How many items it gave. */
  items: number;
  /** How many it got. Null in all lines of a step but the first. */
  arrived: number | null;
  /** The values that its node keeps, by name. */
  kept: JsonObject | null;
  /** On a line that succeeded, some of its items went wrong. */
  error: string | null;
  startedAt: Date | null;
  finishedAt: Date;
  waitedFor: "time" | "person" | null;
}

/** Where to read some fields of the items of one row. */
export interface WantedItems {
  runId: string;
  stepId: string;
  itemIndex: number;
  /**
   * `output` of the step, its `settings` with the references filled in, or
   * `start`: the items that the run began with.
   */
  from: "output" | "settings" | "start";
  /** Paths of fields, as in a reference. */
  fields: string[];
}

/** What the dashboards show, and the runs it is made of. */
export interface HistoryStore {
  /**
   * Gives runs their line and their number, the oldest first. Test runs and
   * events that never ran get none. Returns how many runs it looked at.
   */
  numberRuns(atMost: number): Promise<number>;

  /** Numbered runs that ended or stand still, the oldest first. */
  dueRuns(options: { atMost: number; except: string[] }): Promise<DueRun[]>;

  /** Null if the run is gone, or has another version by now. */
  readRun(
    run: DueRun,
    options: { withWorkflow: boolean },
  ): Promise<HistoryRun | null>;

  /**
   * The items of each row, in the same order as they are wanted. Every item has
   * only those of its own fields that the wanted ones are in.
   */
  readItems(
    workspaceId: string,
    wanted: WantedItems[],
  ): Promise<JsonObject[][]>;

  /**
   * Adds the lines, and marks the run in the same statement. If the run has
   * changed since it was `seen`, it does nothing and returns false. Without a
   * `name`, the run goes by its number.
   */
  writeRun(
    run: DueRun,
    seen: string,
    written: { lines: ActionLine[]; name: string | null },
  ): Promise<boolean>;

  /** Deletes the lines from long ago. */
  removeOld(): Promise<void>;
}
