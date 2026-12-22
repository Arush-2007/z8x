import type { WorkflowDraft } from "@z8x/core/contracts";
import { describe, expect, it } from "vitest";
import {
  commit,
  HISTORY_LIMIT,
  type HistoryState,
  redo,
  startHistory,
  undo,
} from "./history";

const draft = (value: string): WorkflowDraft => ({
  inputs: [{ name: "text", label: "Text", kind: "text", value }],
  steps: [],
  lines: [],
});
const text = ({ inputs }: WorkflowDraft) => inputs[0]?.value;
const texts = ({ past, present, future }: HistoryState) => [
  past.map(text),
  text(present),
  future.map(text),
];
const after = (...values: string[]) =>
  values.reduce(
    (state, value) => commit(state, draft(value)),
    startHistory(draft("a")),
  );

describe("the history", () => {
  it("starts with nothing to undo or redo", () => {
    const state = startHistory(draft("a"));
    expect(undo(state)).toBe(state);
    expect(redo(state)).toBe(state);
  });

  it("ignores an equal draft", () => {
    const state = after("b");
    expect(commit(state, draft("b"))).toBe(state);
  });

  it("goes back and forward again", () => {
    let state = after("b", "c");
    expect(texts(state)).toEqual([["a", "b"], "c", []]);
    state = undo(undo(state));
    expect(texts(state)).toEqual([[], "a", ["b", "c"]]);
    state = redo(state);
    expect(texts(state)).toEqual([["a"], "b", ["c"]]);
  });

  it("forgets what was undone after a new change", () => {
    const state = commit(undo(after("b")), draft("c"));
    expect(texts(state)).toEqual([["a"], "c", []]);
  });

  it("drops the oldest changes above the limit", () => {
    const values = Array.from({ length: HISTORY_LIMIT + 10 }, (_, n) => `${n}`);
    const { past, present } = after(...values);
    expect(past).toHaveLength(HISTORY_LIMIT);
    expect(past.map(text)).toEqual(values.slice(-HISTORY_LIMIT - 1, -1));
    expect(text(present)).toBe(values.at(-1));
  });
});
