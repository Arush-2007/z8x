import type { WorkflowDraft } from "@z8x/core/contracts";
import type { NodeDescription } from "@z8x/core/node-format";
import { referencesIn } from "@z8x/core/references";
import { idsBefore } from "./earlier-steps";

/**
 * A step that uses data from a form, a webhook or another trigger that a person
 * cannot press, while a manual trigger leads to it as well. A test run would have
 * no such data, so the workflow has to be tried in another way.
 */
export function needsRealEvent(
  draft: WorkflowDraft,
  startOf: (step: {
    type: string;
    version: number;
  }) => NodeDescription["start"],
): { step: string; trigger: string } | null {
  const steps = new Map(draft.steps.map((step) => [step.id, step]));
  const kindOf = (id: string) => {
    const step = steps.get(id);
    return step ? startOf(step) : null;
  };
  for (const { id, name, settings } of draft.steps) {
    for (const { stepId } of referencesIn(settings)) {
      const kind = kindOf(stepId);
      if (kind === null || kind === "manual") continue;
      const before = idsBefore(draft, id);
      if (!before.has(stepId)) continue;
      if ([...before].some((earlier) => kindOf(earlier) === "manual")) {
        return { step: name, trigger: steps.get(stepId)?.name ?? stepId };
      }
    }
  }
  return null;
}
