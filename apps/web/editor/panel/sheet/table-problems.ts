import { findColumn } from "@z8x/core/columns";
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
  const was = columnAt(schema, before, setting);
  // Nothing was chosen there, so no column can mend it.
  if (was === null || was === "") return false;
  const columnsOf = ({ hidden }: Form) =>
    seenIn(hidden[names.seen])?.columns ?? null;
  const columns = columnsOf(now);
  // It said that the columns were not read, or it is about those of another tab.
  if (columns === null || columnsOf(before) === null) return true;
  const is = columnAt(schema, now, setting);
  return is === null || findColumn(columns, is) !== -1;
}

/**
 * The column that a place in the form names, such as `conditions.0.column` or
 * `values.Status`. Null if it names none.
 */
function columnAt(
  schema: DescribedSchema,
  form: Form,
  place: string,
): string | null {
  const setting = settingsOf(schema).find(
    ({ name }) => place === name || place.startsWith(`${name}.`),
  );
  return setting ? columnIn(setting, form, place) : null;
}

function columnIn(
  { name, schema, field }: Setting,
  form: Form,
  place: string,
): string | null {
  const value = form.values[name];
  const rest = place.slice(name.length + 1);
  switch (field.kind) {
    case "sheet-column":
      return String(value ?? "");
    case "sheet-columns":
      return (value as { name: string }[]).some((row) => row.name === rest)
        ? rest
        : null;
    case "list":
    case "row-match": {
      const [index = "", ...inner] = rest.split(".");
      const item = (value as ListItem[])[Number(index)];
      return index !== "" && item
        ? columnAt(schema.items ?? {}, item.form, inner.join("."))
        : null;
    }
    default:
      return null;
  }
}
