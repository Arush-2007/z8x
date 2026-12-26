import type { ItemBranches, SavedOutput } from "./items";
import type { PublishedWorkflow } from "./workflow";

/** A spreadsheet that somebody asked for, and that this worker makes. */
export interface ClaimedSpreadsheet {
  id: string;
  workspaceId: string;
  workflowId: string;
  /** Such as `2026-12`, in this time zone. */
  month: string;
  timeZone: string;
  /** Which try it is. It proves that no other worker has begun it since. */
  tries: number;
}

/** A run that ended in the month. */
export interface MonthRun {
  /** Runs are read in the order of their numbers. */
  number: number;
  /** The chosen value, or the number, such as “#12”. */
  name: string;
  status: "succeeded" | "done_with_errors" | "failed" | "stopped";
  startedAt: Date | null;
  finishedAt: Date;
  activeMs: number;
  /** Why something in it went wrong, the first ones. */
  errors: { stepId: string; error: string }[];
}

/** Where to go on reading: after this row, whether there is one or not. */
export interface RowPosition {
  number: number;
  itemIndex: number;
}

/** What a step gave in one of those runs, or for one item of it. */
export interface MonthRow extends RowPosition {
  runId: string;
  runName: string;
  status: "succeeded" | "failed";
  finishedAt: Date | null;
  output: SavedOutput | null;
  branches: ItemBranches | null;
  error: string | null;
}

/** The spreadsheets that people ask for, and what is written into them. */
export interface SpreadsheetStore {
  /**
   * Takes the oldest one that waits, and throws away what another worker had
   * made of it. Null if there is none.
   */
  claim(options: { claimForMs: number }): Promise<ClaimedSpreadsheet | null>;

  /** The versions that ran in the month, the newest first. */
  readVersions(asked: ClaimedSpreadsheet): Promise<PublishedWorkflow[]>;

  readRuns(
    asked: ClaimedSpreadsheet,
    options: { after: number; atMost: number },
  ): Promise<MonthRun[]>;

  /**
   * What one step gave, for runs whose content still exists. A page has about
   * `mostBytes` at most, but a single row may have more. It can also be empty,
   * so only `next` tells whether there is another one.
   */
  readRows(
    asked: ClaimedSpreadsheet,
    stepId: string,
    options: { after: RowPosition | null; atMost: number; mostBytes: number },
  ): Promise<{ rows: MonthRow[]; next: RowPosition | null }>;

  /** Saves the next piece of the file. False as with `renew`. */
  savePart(
    asked: ClaimedSpreadsheet,
    part: { place: number; data: Uint8Array },
  ): Promise<boolean>;

  /**
   * Keeps the claim for longer. False if another worker has it by now, or if
   * nobody wants the file any more.
   */
  renew(
    asked: ClaimedSpreadsheet,
    options: { claimForMs: number },
  ): Promise<boolean>;

  finish(asked: ClaimedSpreadsheet): Promise<void>;

  /** Any worker may try it again after this time. */
  handBack(
    asked: ClaimedSpreadsheet,
    options: { afterMs: number },
  ): Promise<void>;

  /** Nobody tries it again. The person reads the `problem`. */
  giveUp(asked: ClaimedSpreadsheet, problem: string): Promise<void>;

  /** Deletes the ones from yesterday. */
  removeOld(): Promise<void>;
}
