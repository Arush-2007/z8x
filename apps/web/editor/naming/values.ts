import type { WorkflowDraft } from "@z8x/core/contracts";
import type { PickerField, PickerSource } from "../panel/picker/picker-sources";

export type RunName = NonNullable<WorkflowDraft["runName"]>;

/** The path of a field inside what its step gives, without the step's name. */
export const pathIn = ({ label }: PickerSource, { path }: PickerField) =>
  path.slice(label.length + 1);

/** The steps and fields that have the typed text in their name. */
export function findValues(
  sources: PickerSource[],
  typed: string,
): PickerSource[] {
  const wanted = typed.trim().toLowerCase();
  if (wanted === "") return sources;
  const fits = (text = "") => text.toLowerCase().includes(wanted);
  return sources.flatMap((source) => {
    // A step that fits shows all that it gives.
    if (fits(source.label) || fits(source.sublabel)) return [source];
    const fields = source.fields.filter(
      (field) => fits(field.label) || fits(pathIn(source, field)),
    );
    return fields.length > 0 ? [{ ...source, fields }] : [];
  });
}

/**
 * How a chosen value is shown, or null if its step was deleted. The field may be
 * one that no recent run gave.
 */
export function shownValue(
  sources: PickerSource[],
  stepNames: ReadonlyMap<string, string>,
  { stepId, path }: RunName,
): { step: string; field: string; example: string } | null {
  const step = stepNames.get(stepId);
  if (step === undefined) return null;
  const source = sources.find(({ key }) => key === stepId);
  const field = source?.fields.find((one) => pathIn(source, one) === path);
  return { step, field: field?.label ?? path, example: field?.example ?? "" };
}
