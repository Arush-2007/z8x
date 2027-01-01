import { findColumn } from "@z8x/core/columns";
import { type Comparison, matches } from "@z8x/core/compare";
import type { Beside } from "./beside";
import { holds, type ListItem, type Row, type Setting } from "./form";
import { hasReference } from "./picker/variable-field";

/** What a person should know about conditions while they still write them. */
export function warnsOf(
  setting: Setting,
  { form }: Pick<Beside, "form">,
): string | null {
  const warns =
    setting.field.kind === "row-match" ? setting.field.warnIfWritten : null;
  if (!warns || !holds(warns.when, form)) return null;
  const conditions = form.values[setting.name] as ListItem[];
  const written = form.values[warns.setting] as Row[];
  return conditions.length > 0 &&
    conditions.every(({ form }) => holdsFor(form.values, written))
    ? warns.text
    : null;
}

/** Whether it surely holds for a row with these values. */
function holdsFor(
  { column, ...question }: ListItem["form"]["values"],
  written: Row[],
): boolean {
  const at = findColumn(
    written.map(({ name }) => name),
    String(column),
  );
  const value = written[at]?.value ?? "";
  const { operator, compareTo } = question as Omit<Comparison, "value">;
  const isSame = value.trim() === String(compareTo).trim();
  if (hasReference(value) || hasReference(compareTo)) {
    // Nobody knows the values yet. The same field is the same value.
    if (operator === "is_not_empty") return true;
    return isSame && ["equals", "contains", "has_word"].includes(operator);
  }
  if (String(column).trim() === "") return false;
  try {
    return matches({ ...(question as Comparison), value }, "UTC");
  } catch {
    // Such as a date that cannot be read.
    return false;
  }
}
