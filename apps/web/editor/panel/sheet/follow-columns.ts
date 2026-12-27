import { formulaParts, renamesBetween } from "@z8x/core/columns";
import type {
  Json,
  JsonObject,
  WorkflowDraft,
  WorkflowStep,
} from "@z8x/core/contracts";
import type {
  DescribedSchema,
  NodeDescription,
  SeenTab,
} from "@z8x/core/node-format";
import { replaceReferences, writeReference } from "@z8x/core/references";
import {
  type Form,
  type FormValue,
  ITSELF,
  type ListItem,
  type Row,
  settingsOf,
} from "../form";
import { isFilled } from "./match-columns";

type Renames = ReadonlyMap<string, string>;

/** The settings that hold the spreadsheet, the tab and what was seen in it. */
export interface TableSettings {
  file: string;
  tab: string;
  seen: string;
}

export function tableSettingsOf(schema: DescribedSchema): TableSettings | null {
  for (const { name, field } of settingsOf(schema)) {
    if (field.kind !== "google-sheet") continue;
    return { file: name, tab: field.tabSetting, seen: field.seenSetting };
  }
  return null;
}

export const seenIn = (saved: Json | undefined): SeenTab | null =>
  (saved as (JsonObject & SeenTab) | null | undefined) ?? null;

/** The columns that were renamed between two looks at the same tab. */
export const renamesIn = (
  before: SeenTab | null,
  now: SeenTab | null,
): Map<string, string> =>
  renamesBetween(before?.columns ?? [], now?.columns ?? []);

/** The columns that were renamed since the panel opened, in the same tab. */
export const renamesSince = (
  opened: Form,
  form: Form,
  { file, tab, seen }: TableSettings,
): Map<string, string> =>
  opened.values[file] === form.values[file] &&
  opened.values[tab] === form.values[tab]
    ? renamesIn(seenIn(opened.hidden[seen]), seenIn(form.hidden[seen]))
    : new Map();

/** Capitals and spaces around a name do not matter in a setting. */
function newNameOf(name: string, renames: Renames): string {
  const plain = (text: string) => text.trim().toLowerCase();
  for (const [was, is] of renames) if (plain(was) === plain(name)) return is;
  return name;
}

/** A formula cannot name a column with a bracket. That one is shown as missing. */
const inFormula = (formula: string, renames: Renames): string =>
  formulaParts(formula)
    .map(({ text, column }) => {
      if (column === undefined) return text;
      const name = newNameOf(column, renames);
      return name === column || name.includes("]") ? text : `[${name}]`;
    })
    .join("");

/** The form with the new names, wherever a setting names a column. */
export function withNewNames(
  schema: DescribedSchema,
  form: Form,
  renames: Renames,
): Form {
  if (renames.size === 0) return form;
  const values = { ...form.values };
  for (const { name, schema: inner, field } of settingsOf(schema)) {
    const value = values[name];
    if (value === undefined) continue;
    values[name] = ((): FormValue => {
      switch (field.kind) {
        case "sheet-column":
          return newNameOf(value as string, renames);
        case "sheet-columns": {
          const rows = value as Row[];
          const taken = rows.filter(isFilled).map((row) => row.name);
          return rows.map((row) => {
            const name = newNameOf(row.name, renames);
            // Somebody has filled it already. The old one is shown as missing.
            return taken.includes(name) ? row : { ...row, name };
          });
        }
        case "sheet-formula":
          return inFormula(value as string, renames);
        case "list":
        case "row-match":
        case "colour-rules":
          return (value as ListItem[]).map((item) => ({
            ...item,
            form: withNewNames(inner.items ?? {}, item.form, renames),
          }));
        default:
          return value;
      }
    })();
  }
  return { ...form, values };
}

/** The same for saved settings. */
function withNewNamesSaved(
  schema: DescribedSchema,
  settings: JsonObject,
  renames: Renames,
): JsonObject {
  const next = { ...settings };
  for (const { name, schema: inner, field } of settingsOf(schema)) {
    const value = next[name];
    if (value === undefined || value === null) continue;
    if (field.kind === "sheet-column") {
      next[name] = newNameOf(String(value), renames);
    } else if (field.kind === "sheet-columns") {
      const record = value as JsonObject;
      next[name] = Object.fromEntries(
        Object.entries(record).map(([column, text]) => {
          const is = newNameOf(column, renames);
          return [Object.hasOwn(record, is) ? column : is, text];
        }),
      );
    } else if (field.kind === "sheet-formula") {
      next[name] = inFormula(String(value), renames);
    } else if (["list", "row-match", "colour-rules"].includes(field.kind)) {
      const items = inner.items ?? {};
      next[name] = (value as Json[]).map((item) =>
        items.properties
          ? withNewNamesSaved(items, item as JsonObject, renames)
          : (withNewNamesSaved(items, { [ITSELF]: item }, renames)[ITSELF] ??
            item),
      );
    }
  }
  return next;
}

/**
 * After a step was saved with what its tab is like now, brings the rest of the
 * workflow up to date: the other steps with the same tab, and every reference to
 * a column that has another name. Otherwise such a reference would be empty, and
 * nobody would know. Null when nothing else changes.
 *
 * @param draft with the step as it was saved
 * @param before the step until then
 */
export function followColumns(
  draft: WorkflowDraft,
  before: WorkflowStep,
  nodeOf: (step: WorkflowStep) => NodeDescription | undefined,
): WorkflowDraft | null {
  const tableOf = (step: WorkflowStep) => {
    const node = nodeOf(step);
    const names = node && tableSettingsOf(node.input);
    if (!names) return null;
    const { settings } = step;
    return {
      node,
      names,
      file: settings[names.file],
      // Older drafts may hold it as a number.
      tab: String(settings[names.tab] ?? ""),
      seen: seenIn(settings[names.seen]),
    };
  };
  const saved = draft.steps.find(({ id }) => id === before.id);
  const now = saved && tableOf(saved);
  if (!now?.seen?.columns) return null;
  const { spreadsheet, tab, columns } = now.seen;

  const renamesOf = new Map<string, Renames>();
  let hasChanged = false;
  const steps = draft.steps.map((step) => {
    const isSaved = step.id === before.id;
    const table = tableOf(isSaved ? before : step);
    if (!table?.seen || table.file !== now.file || table.tab !== now.tab) {
      return step;
    }
    const renames = renamesIn(table.seen, now.seen);
    if (renames.size > 0) renamesOf.set(step.id, renames);
    const seen = { ...table.seen, spreadsheet, tab, columns };
    if (isSaved || JSON.stringify(seen) === JSON.stringify(table.seen)) {
      return step;
    }
    hasChanged = true;
    const settings = withNewNamesSaved(
      table.node.input,
      step.settings,
      renames,
    );
    return { ...step, settings: { ...settings, [table.names.seen]: seen } };
  });

  /** The fields of the output whose names are the columns, such as `row`. */
  const recordsOf = new Map(
    draft.steps.flatMap((step) =>
      renamesOf.has(step.id)
        ? [
            [
              step.id,
              Object.entries(nodeOf(step)?.output.properties ?? {}).flatMap(
                ([name, { namesFrom }]) => (namesFrom ? [name] : []),
              ),
            ] as const,
          ]
        : [],
    ),
  );
  const newPath = (stepId: string, path: string): string => {
    for (const record of recordsOf.get(stepId) ?? []) {
      if (!path.startsWith(`${record}.`)) continue;
      const is = renamesOf.get(stepId)?.get(path.slice(record.length + 1));
      // A reference cannot hold these two.
      if (is !== undefined && !/[<>]/.test(is)) return `${record}.${is}`;
    }
    return path;
  };
  const followed = steps.map((step) => {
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
    steps: followed,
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
