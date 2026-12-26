import type { WorkflowDraft, WorkflowStep } from "@z8x/core/contracts";
import { inOrder } from "@z8x/core/references";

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
