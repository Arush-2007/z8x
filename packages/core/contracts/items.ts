import type { Json, JsonObject } from "./json";

/** One item of an earlier step: the step's id, and the item's place in its list. */
export type ItemOrigin = readonly [stepId: string, itemIndex: number];

/**
 * Where each item of a step came from, in the same order as the items. An item
 * has one origin, or several when a node merged items. A trigger's items have none.
 */
export type ItemOrigins = readonly (readonly ItemOrigin[])[];

/**
 * Something a workflow changed in a resource that triggers may watch, such as
 * one row of a spreadsheet. Checks compare what they find with these, so a
 * workflow does not start itself.
 */
export interface ResourceChange {
  /** Written the same way as the `resource` of the trigger that watches it. */
  resource: string;
  /** Where in the resource, such as a tab and row. */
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

/** A step's output as saved: in full, as a sample, or as a link to a large file. */
export type SavedOutput =
  | { kind: "full"; items: JsonObject[] }
  | { kind: "sample"; items: JsonObject[]; count: number }
  | { kind: "file"; key: string; count: number };
