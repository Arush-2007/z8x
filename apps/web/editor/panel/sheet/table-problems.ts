import { columnsInFormula, findColumn } from "@z8x/core/columns";
import type { DescribedSchema } from "@z8x/core/node-format";
import {
  type Form,
  type FormProblem,
  type ListItem,
  type Setting,
  settingsOf,
} from "../form";
import { seenIn, tableSettingsOf } from "./follow-columns";

/**
 * Whether a message says nothing true any more, after another look at the tab or
 * another choice of one. A look mends only what is about a column. Every other
 * message stays until a person changes what it is about.
 */
export function isSettled(
  schema: DescribedSchema,
  { setting, kind }: FormProblem,
  before: Form,
  now: Form,
): boolean {
  // The question itself stays on the screen, and saving asks for the answer again.
  if (kind === "question") return true;
  const names = tableSettingsOf(schema);
  if (setting === null || kind === "reference" || !names) return false;
  if (setting === names.file || setting === names.tab) {
    return before.values[setting] !== now.values[setting];
  }
  const seenOf = ({ hidden }: Form) => seenIn(hidden[names.seen])?.columns;
  /** Whether it names a column that the tab does not have, as far as we know. */
  const lacksOne = (form: Form) => {
    const columns = seenOf(form);
    return columnsAt(schema, form, setting).some(
      (name) => !columns || findColumn(columns, name) === -1,
    );
  };
  // Otherwise it is not about a column.
  if (!lacksOne(before)) return false;
  // It said that the columns were not read, or it is about those of another tab.
  return !seenOf(before) || !seenOf(now) || !lacksOne(now);
}

/**
 * The columns that a place in the form names, such as `conditions.0.column`,
 * `values.Status` or `rules.0.formula`.
 */
function columnsAt(
  schema: DescribedSchema,
  form: Form,
  place: string,
): string[] {
  const setting = settingsOf(schema).find(
    ({ name }) => place === name || place.startsWith(`${name}.`),
  );
  return setting ? columnsIn(setting, form, place) : [];
}

function columnsIn(
  { name, schema, field }: Setting,
  form: Form,
  place: string,
): string[] {
  const value = form.values[name];
  const rest = place.slice(name.length + 1);
  switch (field.kind) {
    case "sheet-column":
      // Empty while nothing is chosen there, so no column can mend it.
      return value ? [String(value)] : [];
    case "sheet-formula":
      return columnsInFormula(String(value ?? ""));
    case "sheet-columns":
      return (value as { name: string }[]).some((row) => row.name === rest)
        ? [rest]
        : [];
    case "list":
    case "row-match":
    case "colour-rules": {
      const [index = "", ...inner] = rest.split(".");
      const item = (value as ListItem[])[Number(index)];
      return index !== "" && item
        ? columnsAt(schema.items ?? {}, item.form, inner.join("."))
        : [];
    }
    default:
      return [];
  }
}
