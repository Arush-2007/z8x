import type { Json, WorkflowDraft, WorkflowStep } from "@z8x/core/contracts";
import type { NodeDescription } from "@z8x/core/node-format";
import { withNewPaths } from "./new-paths";

/**
 * After a step was saved, brings the references of the other steps up to date
 * when an item of one of its lists has another name, such as a value of Format
 * text. Otherwise such a reference would be empty, and nobody would know. Null
 * when nothing else changes.
 *
 * @param draft with the step as it was saved
 * @param before the step until then
 */
export function followNames(
  draft: WorkflowDraft,
  before: WorkflowStep,
  nodeOf: (step: WorkflowStep) => NodeDescription | undefined,
): WorkflowDraft | null {
  const saved = draft.steps.find(({ id }) => id === before.id);
  const node = saved && nodeOf(saved);
  if (!node) return null;

  const newPaths = new Map<string, string>();
  for (const [output, { namesFrom = "" }] of Object.entries(
    node.output.properties ?? {},
  )) {
    const [list = "", name = ""] = namesFrom.split(".");
    const field = node.input.properties?.[list]?.field;
    if (field?.kind !== "list" || !field.idSetting) continue;
    const { idSetting } = field;
    const namesIn = (settings: Json | undefined) =>
      new Map(
        (Array.isArray(settings) ? settings : []).flatMap((item) => {
          const { [idSetting]: id, [name]: called } = item as Record<
            string,
            unknown
          >;
          return typeof id === "string" && typeof called === "string"
            ? [[id, called.trim()] as const]
            : [];
        }),
      );
    const now = namesIn(saved.settings[list]);
    for (const [id, was] of namesIn(before.settings[list])) {
      const is = now.get(id);
      if (!is || is === was) continue;
      newPaths.set(`${output}.${was}`, `${output}.${is}`);
    }
  }
  if (newPaths.size === 0) return null;
  return withNewPaths(draft, (stepId, path) =>
    stepId === before.id ? (newPaths.get(path) ?? path) : path,
  );
}
