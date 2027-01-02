import { findColumn, notFound } from "@z8x/core/columns";
import type { DescribedSchema } from "@z8x/core/node-format";
import {
  type Form,
  type ListItem,
  type Setting,
  settingsOf,
  shownSettings,
} from "../form";
import { columnsBeside, withCreated } from "./columns-beside";
import { seenIn, tableSettingsOf } from "./table-settings";

/** The columns that a setting of the step can name. Null until the tab was read. */
export function columnsToChoose(
  schema: DescribedSchema,
  form: Form,
): string[] | null {
  const table = tableSettingsOf(schema);
  const columns = (table && seenIn(form.hidden[table.seen])?.columns) ?? null;
  if (!columns?.length) return columns;
  for (const { field } of shownSettings(schema, form)) {
    if (field.kind !== "sheet-columns") continue;
    const beside = { settings: settingsOf(schema), form };
    return withCreated(columns, columnsBeside(field, beside).created);
  }
  return columns;
}

/**
 * What is wrong with the columns that some settings name, for a line that stands
 * for these settings while nobody sees them.
 */
export function missingIn(
  settings: Setting[],
  form: Form,
  { columns, headingRow }: { columns: string[] | null; headingRow: number },
): string[] {
  if (!columns?.length) return [];
  const named = namesIn(settings, form).filter(
    (name) => name.trim() !== "" && findColumn(columns, name) === -1,
  );
  return [...new Set(named)].map((name) => notFound(name, headingRow));
}

const namesIn = (settings: Setting[], form: Form): string[] =>
  settings.flatMap(({ name, schema, field }) => {
    const value = form.values[name];
    if (field.kind === "sheet-column") return String(value ?? "");
    if (field.kind !== "list" && field.kind !== "row-match") return [];
    const items = schema.items ?? {};
    return ((value ?? []) as ListItem[]).flatMap((item) =>
      namesIn(shownSettings(items, item.form), item.form),
    );
  });
