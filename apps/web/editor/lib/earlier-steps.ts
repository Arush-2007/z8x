import type { WorkflowDraft, WorkflowStep } from "@z8x/core/contracts";

/** The ids of every step that runs before this one, in no order. */
export function idsBefore(
  { lines }: Pick<WorkflowDraft, "lines">,
  stepId: string,
): Set<string> {
  const earlier = new Set([stepId]);
  // A set also visits what is added to it on the way.
  for (const id of earlier) {
    for (const { from, to } of lines) if (to === id) earlier.add(from);
  }
  earlier.delete(stepId);
  return earlier;
}

/** Every step that runs before this one, in the order they run. */
export function earlierSteps(
  { steps, lines }: WorkflowDraft,
  stepId: string,
): WorkflowStep[] {
  const earlier = idsBefore({ lines }, stepId);
  return inOrder({ steps: steps.filter(({ id }) => earlier.has(id)), lines });
}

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
