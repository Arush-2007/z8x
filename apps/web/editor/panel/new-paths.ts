import type { Json, JsonObject, WorkflowDraft } from "@z8x/core/contracts";
import { replaceReferences, writeReference } from "@z8x/core/references";

/**
 * Brings every reference up to date after something that a step gives has got
 * another name. Null when no reference changes.
 */
export function withNewPaths(
  draft: WorkflowDraft,
  newPath: (stepId: string, path: string) => string,
): WorkflowDraft | null {
  let hasChanged = false;
  const steps = draft.steps.map((step) => {
    const settings = withReferences(step.settings, (text) =>
      replaceReferences(text, ({ stepId, path }, written) => {
        const next = newPath(stepId, path);
        return next === path ? written : writeReference({ stepId, path: next });
      }),
    ) as JsonObject;
    if (settings === step.settings) return step;
    hasChanged = true;
    return { ...step, settings };
  });
  const { runName } = draft;
  const path = runName && newPath(runName.stepId, runName.path);
  if (path !== runName?.path) hasChanged = true;
  if (!hasChanged) return null;
  return {
    ...draft,
    steps,
    ...(runName && path && { runName: { ...runName, path } }),
  };
}

/** Changes every text, however deep. What has no change stays the same object. */
function withReferences(value: Json, change: (text: string) => string): Json {
  if (typeof value === "string") return change(value);
  if (value === null || typeof value !== "object") return value;
  let isSame = true;
  const inner = (each: Json) => {
    const next = withReferences(each, change);
    if (next !== each) isSame = false;
    return next;
  };
  const next = Array.isArray(value)
    ? value.map(inner)
    : Object.fromEntries(
        Object.entries(value).map(([name, each]) => [name, inner(each)]),
      );
  return isSame ? value : next;
}
