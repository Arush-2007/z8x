"use client";

import type { NodeDescription } from "@z8x/core/node-format";
import { createContext, type ReactNode, useContext } from "react";
import type { RunView } from "../runs/run-view";
import type { StepData } from "./lib/draft";
import type { From } from "./lib/place-step";
import type { Branch } from "./lib/shown-check";
import type { Value } from "./lib/value";
import type { EditorSession } from "./session";
import type { StepStates } from "./step-states";

/** A line, or a way out that leads nowhere yet. */
export type Gap = { lineId: string } | { from: Omit<From, "offset"> };

/** With the place of the pointer in the window. */
export type InsertAt = Gap & { x: number; y: number };

/**
 * What every part of the editor can reach. It stays the same object while the
 * editor is open, so it never redraws anything. What changes is a `Value`.
 */
export interface EditorContextValue {
  workflowId: string;
  /** How each step of the run that is shown is doing. Use `set` with a new map. */
  stepStates: Value<StepStates>;
  /** The run that the canvas shows, or null. */
  shownRun: Value<RunView | null>;
  /** The id of a run that is not shown, although it is the latest one. */
  hiddenRun: Value<string | null>;
  session: EditorSession;
  /** The node of a step, or undefined if this version no longer exists. */
  nodeOf(step: { type: string; version: number }): NodeDescription | undefined;
  /** The newest version of every node, by type. */
  newest: ReadonlyMap<string, NodeDescription>;
  iconOf(step: { type: string; version: number }): ReactNode;
  /** The settings of a new step hold at most what it does. */
  newStepBranchesOf(step: {
    type: string;
    version: number;
    settings?: StepData["settings"];
  }): Branch[];
  /** The step whose settings are open. */
  openStep: Value<string | null>;
  isPickerOpen: Value<boolean>;
  /** Whether somebody looks for a step of this workflow. */
  isFindOpen: Value<boolean>;
  /** Where a small list of steps is open, after a click on a “+”. */
  insertAt: Value<InsertAt | null>;
  /** The step under the pointer. Only its toolbar watches it. */
  hoveredStep: Value<string | null>;
  /** Whether a line shows its buttons. Those of a step would cover them. */
  isLineOpen: Value<boolean>;
  /** Whether dragging on free space selects steps or moves the canvas. */
  tool: Value<"select" | "move">;
  /** Start downloading, when the pointer or the focus comes near. */
  preloadPicker(): void;
  preloadFindStep(): void;
  preloadInsertMenu(): void;
  preloadStepPanel(): void;
}

export const EditorContext = createContext<EditorContextValue | null>(null);

export function useEditor(): EditorContextValue {
  const editor = useContext(EditorContext);
  if (!editor) throw new Error("useEditor works only inside the editor");
  return editor;
}
