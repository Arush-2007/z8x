"use client";

import type { NodeDescription } from "@z8x/core/node-format";
import { createContext, type ReactNode, useContext } from "react";
import type { Branch } from "./lib/shown-check";
import type { Value } from "./lib/value";
import type { EditorSession } from "./session";
import type { StepStates } from "./step-states";

/**
 * What every part of the editor can reach. It stays the same object while the
 * editor is open, so it never redraws anything. What changes is a `Value`.
 */
export interface EditorContextValue {
  workflowId: string;
  /** How each step of the run that is shown is doing. Use `set` with a new map. */
  stepStates: Value<StepStates>;
  session: EditorSession;
  /** The node of a step, or undefined if this version no longer exists. */
  nodeOf(step: { type: string; version: number }): NodeDescription | undefined;
  /** The newest version of every node, by type. */
  newest: ReadonlyMap<string, NodeDescription>;
  iconOf(step: { type: string; version: number }): ReactNode;
  newStepBranchesOf(step: { type: string; version: number }): Branch[];
  /** The step whose settings are open. */
  openStep: Value<string | null>;
  isPickerOpen: Value<boolean>;
  /** Start downloading, when the pointer or the focus comes near. */
  preloadPicker(): void;
  preloadStepPanel(): void;
}

export const EditorContext = createContext<EditorContextValue | null>(null);

export function useEditor(): EditorContextValue {
  const editor = useContext(EditorContext);
  if (!editor) throw new Error("useEditor works only inside the editor");
  return editor;
}
