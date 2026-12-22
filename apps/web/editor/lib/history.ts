import type { WorkflowDraft } from "@z8x/core/contracts";

/** How many changes can be undone. */
export const HISTORY_LIMIT = 50;

/**
 * The drafts before and after the one on the canvas. Nothing changes a draft
 * once it is here, so they share their settings and cost little.
 */
export interface HistoryState {
  past: WorkflowDraft[];
  present: WorkflowDraft;
  future: WorkflowDraft[];
}

export const startHistory = (present: WorkflowDraft): HistoryState => ({
  past: [],
  present,
  future: [],
});

/** Two drafts that `toDraft` made are equal when their texts are. */
export const isSameDraft = (a: WorkflowDraft, b: WorkflowDraft): boolean =>
  a === b || JSON.stringify(a) === JSON.stringify(b);

/** Returns the same state when the draft did not change. */
export function commit(
  state: HistoryState,
  draft: WorkflowDraft,
): HistoryState {
  if (isSameDraft(state.present, draft)) return state;
  return {
    past: [...state.past, state.present].slice(-HISTORY_LIMIT),
    present: draft,
    future: [],
  };
}

/** Returns the same state when there is nothing to undo. */
export function undo(state: HistoryState): HistoryState {
  const present = state.past.at(-1);
  if (!present) return state;
  return {
    past: state.past.slice(0, -1),
    present,
    future: [state.present, ...state.future],
  };
}

/** Returns the same state when there is nothing to redo. */
export function redo(state: HistoryState): HistoryState {
  const [present, ...future] = state.future;
  if (!present) return state;
  return { past: [...state.past, state.present], present, future };
}
