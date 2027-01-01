import { findColumn } from "@z8x/core/columns";
import type { Field } from "@z8x/core/node-format";
import type { Beside } from "../beside";
import { type Form, holds, ITSELF, type ListItem, settingsOf } from "../form";

type ColumnsSetting = Extract<Field, { kind: "sheet-columns" }>;

/** What other settings of the step say about the columns that it fills in. */
export interface ColumnsBeside {
  /** It has only the columns that a person adds. */
  someOnly: ColumnsSetting["someOnly"] | null;
  /** The columns that the step numbers by itself. */
  numbered: string[];
  /** The ones that it adds to the tab. Null when it cannot. */
  created: string[] | null;
}

export function columnsBeside(
  field: ColumnsSetting,
  { settings, form }: Pick<Beside, "settings" | "form">,
): ColumnsBeside {
  const { someOnly, numberedSetting, newSetting } = field;
  if (someOnly && holds(someOnly, form)) {
    return { someOnly, numbered: [], created: null };
  }
  const numbered = settings.find(({ name }) => name === numberedSetting);
  const column = settingsOf(numbered?.schema.items ?? {}).find(
    ({ field }) => field.kind === "sheet-column",
  );
  const items = (numbered && form.values[numbered.name]) ?? [];
  return {
    someOnly: null,
    numbered: (items as ListItem[])
      .map(({ form }) => String(form.values[column?.name ?? ITSELF] ?? ""))
      .filter((name) => name.trim() !== ""),
    created: newSetting === undefined ? null : createdIn(form, newSetting),
  };
}

const createdIn = ({ hidden }: Form, setting: string): string[] => {
  const names = hidden[setting];
  return Array.isArray(names) ? names.map(String) : [];
};

/** The columns of the tab, and after them those that the step adds. */
export const withCreated = (
  columns: string[],
  created: string[] | null,
): string[] => [
  ...columns,
  ...(created ?? []).filter((name) => findColumn(columns, name) === -1),
];
