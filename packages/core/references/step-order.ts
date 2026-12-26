import type { WorkflowDraft, WorkflowStep } from "../contracts/workflow";

/** The steps in the order they run. */
export function inOrder({
  steps,
  lines,
}: Pick<WorkflowDraft, "steps" | "lines">): WorkflowStep[] {
  const sorted: WorkflowStep[] = [];
  const left = new Set(steps);
  while (left.size > 0) {
    const isLeft = new Set([...left].map(({ id }) => id));
    const next = [...left].find(
      ({ id }) => !lines.some(({ from, to }) => to === id && isLeft.has(from)),
    );
    // In a loop no step comes first. The check of the draft reports it.
    if (!next) return [...sorted, ...left];
    left.delete(next);
    sorted.push(next);
  }
  return sorted;
}
