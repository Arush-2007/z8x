import type { Json, JsonObject } from "./json";

/** One item of an earlier step: the step's id, and the item's place in its list. */
export type ItemOrigin = readonly [stepId: string, itemIndex: number];

/**
 * Where each item of a step came from, in the same order as the items. An item
 * has one origin, or several when a node merged items. A trigger's items have none.
 */
export type ItemOrigins = readonly (readonly ItemOrigin[])[];

/** The branch each item of a step left by, in the same order as the items. */
export type ItemBranches = readonly (string | null)[];

/**
 * Something that changed in a resource that triggers may watch, such as one cell
 * of a spreadsheet. A `write` reports what it changed, and a check reports what
 * it found changed. Comparing the two keeps a workflow from starting itself.
 */
export interface ResourceChange {
  /** Written the same way as the `resource` of the trigger that watches it. */
  resource: string;
  /** Where in the resource, such as a tab, row and column. */
  place: string;
  value: Json;
}

/** The step and items being sent right now, saved before the sending starts. */
export interface InFlight {
  stepId: string;
  itemIndexes: number[];
}

export interface SavedError {
  kind: "busy" | "sign-in-expired" | "temporary" | "permanent" | "unknown";
  message: string;
}

/**
 * The one field of an item that stands for a lost answer: a person said that it
 * arrived, but nobody knows what the app gave back. A later step that needs
 * another field of it fails, instead of going on with an empty value.
 */
export const ANSWER_LOST = "answer-lost";

/** A step's output as saved: in full, as a sample, or as a link to a large file. */
export type SavedOutput =
  | { kind: "full"; items: JsonObject[] }
  | { kind: "sample"; items: JsonObject[]; count: number }
  /** `bytes` is missing in rows from before it was saved. */
  | { kind: "file"; key: string; count: number; bytes?: number };
