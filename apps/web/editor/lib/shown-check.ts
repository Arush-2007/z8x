import type { DraftProblem } from "@z8x/core/references";
import type { EditorCheck } from "../check";

export type Branch = { id: string; name: string };

/** The newest check, sorted by step. */
export interface ShownCheck extends EditorCheck {
  problemsOf: Record<string, DraftProblem[]>;
}

/**
 * Adds the answer of a save. What is the same as before stays the same object, so
 * only steps whose problems or branches changed are drawn again. Branches of steps
 * that the saved draft did not have yet stay.
 */
export function withCheck(
  before: ShownCheck | null,
  check: EditorCheck,
): ShownCheck {
  const problemsOf: ShownCheck["problemsOf"] = {};
  for (const problem of check.problems) {
    if (problem.stepId === null) continue;
    const others = problemsOf[problem.stepId];
    if (others) others.push(problem);
    else problemsOf[problem.stepId] = [problem];
  }
  return {
    ...check,
    problemsOf: keepSame(before?.problemsOf, problemsOf),
    branches: {
      ...before?.branches,
      ...keepSame(before?.branches, check.branches),
    },
  };
}

function keepSame<T>(
  before: Record<string, T> | undefined,
  after: Record<string, T>,
): Record<string, T> {
  return Object.fromEntries(
    Object.entries(after).map(([id, value]) => {
      const old = before?.[id];
      const isSame = JSON.stringify(old) === JSON.stringify(value);
      return [id, isSame && old !== undefined ? old : value];
    }),
  );
}

/**
 * A step that no trigger leads to is only a warning. `core` has the same rule, but
 * its file would bring the whole check into the browser.
 */
export const stopsRunning = ({ kind }: DraftProblem): boolean =>
  kind !== "never-runs";
