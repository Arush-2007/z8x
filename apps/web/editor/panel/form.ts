import type { Json, JsonObject } from "@z8x/core/contracts";
import type { DescribedSchema, Field, ShowWhen } from "@z8x/core/node-format";
import {
  asText,
  type DraftProblem,
  withStepIds,
  withStepNames,
} from "@z8x/core/references";

import { isDateValue } from "./fields/date-text";
import { wordsIn } from "./fields/words";

/** One line of a name-and-value field. */
export interface Row {
  key: string;
  name: string;
  value: string;
  /** What was saved when it is not a text. Kept until the person changes it. */
  saved?: Json;
}

export interface JsonValue {
  mode: "fields" | "text";
  rows: Row[];
  text: string;
  /** The text shows data, so it is saved as data and not as a text. */
  isData: boolean;
}

export interface ListItem {
  /** Tells the items apart on the screen. It is never saved. */
  key: string;
  form: Form;
}

export type FormValue =
  string | boolean | string[] | Row[] | JsonValue | ListItem[];

/** The settings as the panel edits them, with step names in the references. */
export interface Form {
  values: Record<string, FormValue>;
  /** Saved settings without a field, such as the id of a case. */
  hidden: JsonObject;
}

export interface Setting {
  name: string;
  schema: DescribedSchema;
  field: Field;
}

/** A problem as the check gives it: `setting` is a place such as `cases.0.value`. */
export interface FormProblem {
  setting: string | null;
  message: string;
  /** What it is about, where that decides how long it stays. */
  kind?: DraftProblem["kind"] | "question";
}

type Translate = (text: string) => string;

/** Its value is a list of items with a form each. */
const isList = ({ kind }: Field) =>
  kind === "list" || kind === "row-match" || kind === "colour-rules";

/** Its value is a record, shown as names with a value each. */
const isRecordOfTexts = ({ kind }: Field) =>
  kind === "name-and-value" || kind === "sheet-columns";

/** The setting of a list whose items are single fields. */
export const ITSELF = "";

/** The settings of a schema that a person fills in, in order. */
export function settingsOf(schema: DescribedSchema): Setting[] {
  if (!schema.properties) {
    return schema.field ? [{ name: ITSELF, schema, field: schema.field }] : [];
  }
  return Object.entries(schema.properties).flatMap(([name, inner]) =>
    inner.field ? [{ name, schema: inner, field: inner.field }] : [],
  );
}

export const placeIn = (place: string, name: string | number): string =>
  [place, name].filter((part) => part !== "").join(".");

// ---------------------------------------------------------------- Opening

/** Makes the form out of saved settings. New settings get what they start with. */
export function openForm(
  schema: DescribedSchema,
  settings: JsonObject,
  nameOf: (stepId: string) => string | undefined,
): Form {
  return formOf(schema, settings, (text) => withStepNames(text, nameOf));
}

function formOf(
  schema: DescribedSchema,
  saved: JsonObject,
  toNames: Translate,
): Form {
  const shown = settingsOf(schema);
  const names = new Set(shown.map(({ name }) => name));
  return {
    values: Object.fromEntries(
      shown.map((setting) => [
        setting.name,
        startValue(setting, savedOrDefault(setting, saved), toNames),
      ]),
    ),
    hidden: Object.fromEntries(
      Object.entries(saved).filter(([name]) => !names.has(name)),
    ),
  };
}

/** Only a field for any JSON can hold null. */
const savedOrDefault = (
  { name, schema, field }: Setting,
  saved: JsonObject,
): Json | undefined =>
  field.kind === "json" && saved[name] === null
    ? null
    : (saved[name] ?? schema.default);

function startValue(
  { schema, field }: Setting,
  saved: Json | undefined,
  toNames: Translate,
): FormValue {
  switch (field.kind) {
    case "yes-no":
      return saved === true;
    case "choice":
      return asText(saved ?? (schema.enum as Json[] | undefined)?.[0]);
    case "choices":
      return Array.isArray(saved) ? saved.map(asText) : [];
    case "name-and-value":
    case "sheet-columns":
      return rowsOf(saved, toNames);
    case "json":
      return jsonValueOf(saved, toNames);
    case "list":
    case "row-match":
    case "colour-rules": {
      const items = Array.isArray(saved) ? saved : [];
      // One with a text for an empty list starts without items. So do columns,
      // which are chosen from a list of their names.
      const isFree =
        (field.kind === "list" && field.empty !== undefined) ||
        schema.items?.field?.kind === "sheet-column";
      const least = isFree ? 0 : Number(schema.minItems ?? 0);
      return items.length === 0 && least > 0
        ? Array.from({ length: least }, () => newItem(schema, field))
        : items.map((item) => ({
            key: crypto.randomUUID(),
            form: formOf(
              schema.items ?? {},
              isRecord(item) ? item : { [ITSELF]: item },
              toNames,
            ),
          }));
    }
    case "schedule":
      return asText(saved ?? FIRST_SCHEDULE);
    default:
      return toNames(asText(saved));
  }
}

/** Every day at 9. What a new schedule starts with, as in its field. */
const FIRST_SCHEDULE = "0 9 * * *";

/** An item that a person adds to a list. It gets its permanent id here. */
export function newItem(schema: DescribedSchema, field: Field): ListItem {
  const id = field.kind === "list" ? field.idSetting : undefined;
  return {
    key: crypto.randomUUID(),
    form: formOf(
      schema.items ?? {},
      id ? { [id]: crypto.randomUUID() } : {},
      (text) => text,
    ),
  };
}

export const newRow = (name = "", value = ""): Row => ({
  key: crypto.randomUUID(),
  name,
  value,
});

function rowsOf(saved: Json | undefined, toNames: Translate): Row[] {
  if (!isRecord(saved)) return [];
  return Object.entries(saved).map(([name, value]) => ({
    ...newRow(name, toNames(asText(value))),
    ...(typeof value === "string" ? {} : { saved: value }),
  }));
}

function jsonValueOf(saved: Json | undefined, toNames: Translate): JsonValue {
  const empty: JsonValue = {
    mode: "fields",
    rows: [],
    text: "",
    isData: false,
  };
  if (saved === undefined) return empty;
  if (typeof saved === "string") {
    return { ...empty, mode: "text", text: toNames(saved) };
  }
  if (fitsInRows(saved)) return { ...empty, rows: rowsOf(saved, toNames) };
  const text = toNames(JSON.stringify(saved, null, 2));
  return { ...empty, mode: "text", text, isData: true };
}

/** Rows cannot show lists and objects inside each other, or that there are none. */
function fitsInRows(value: Json): value is JsonObject {
  if (!isRecord(value)) return false;
  const inner = Object.values(value);
  return (
    inner.length > 0 &&
    inner.every((each) => each === null || typeof each !== "object")
  );
}

/**
 * Shows the same JSON in the other way. Null when that way cannot show it, so
 * that nothing is lost by looking.
 */
export function inMode(
  value: JsonValue,
  mode: JsonValue["mode"],
): JsonValue | null {
  if (mode === value.mode) return value;
  const same: Translate = (text) => text;
  if (mode === "text") {
    if (problemsInRows("", value.rows).length > 0) return null;
    const record = recordOf(value.rows, same);
    const isEmpty = Object.keys(record).length === 0;
    return {
      mode,
      rows: [],
      text: isEmpty ? "" : JSON.stringify(record, null, 2),
      isData: !isEmpty,
    };
  }
  const empty: JsonValue = { mode, rows: [], text: "", isData: false };
  if (value.text.trim() === "") return empty;
  if (!isJson(value.text) || roundedIn(value.text)) return null;
  const data: Json = JSON.parse(value.text);
  return fitsInRows(data) ? { ...empty, rows: rowsOf(data, same) } : null;
}

/** Someone who clears the text may write anything, not only JSON. */
export const withText = (value: JsonValue, text: string): JsonValue => ({
  ...value,
  text,
  isData: value.isData && text.trim() !== "",
});

function isRecord(value: unknown): value is JsonObject {
  return value !== null && typeof value === "object" && !Array.isArray(value);
}

// ----------------------------------------------------------------- Showing

/** The settings that the others allow to be seen right now. */
export function shownSettings(schema: DescribedSchema, form: Form): Setting[] {
  const settings = settingsOf(schema);
  const isShown = ({ field }: Setting, asking: string[] = []): boolean => {
    const { showWhen } = field;
    if (!showWhen) return true;
    const other = settings.find(({ name }) => name === showWhen.setting);
    if (!other || asking.includes(other.name)) return true;
    const value = form.values[other.name];
    return isShown(other, [...asking, other.name]) && isOneOf(showWhen, value);
  };
  return settings.filter((setting) => isShown(setting));
}

const isOneOf = ({ values }: ShowWhen, value: FormValue | undefined) =>
  // Of several choices, one is enough.
  (Array.isArray(value) ? value : [value]).some((one) =>
    values.some((wanted) => String(wanted) === String(one)),
  );

/** Whether nothing uses this setting, given the other answers in the form. */
export const isUnused = (
  { field: { unusedWhen } }: Setting,
  form: Form,
): boolean =>
  unusedWhen?.every((when) => isOneOf(when, form.values[when.setting])) ??
  false;

/** How a setting is asked for, given the other answers in the form. */
export function asAsked(setting: Setting, form: Form): Setting {
  const {
    kindWhen = [],
    placeholderWhen = [],
    descriptionWhen = [],
    ...field
  } = setting.field;
  const isChosen = (when: ShowWhen) => isOneOf(when, form.values[when.setting]);
  const description =
    descriptionWhen.find(isChosen)?.description ?? setting.schema.description;
  const placeholder =
    placeholderWhen.find(isChosen)?.placeholder ?? field.placeholder;
  const kind = kindWhen.find(isChosen)?.kind;
  return {
    ...setting,
    // Typed as JSON, which has no place for an undefined description.
    schema: Object.assign({}, setting.schema, { description }),
    field: kind ? { ...field, kind, placeholder } : { ...field, placeholder },
  };
}

/** Where a message can be shown: the place of every field on the screen. */
export function placesOf(
  schema: DescribedSchema,
  form: Form,
  place = "",
): string[] {
  return shownSettings(schema, form).flatMap((setting) => {
    const own = placeIn(place, setting.name);
    const value = form.values[setting.name];
    if (!isList(setting.field)) return [own];
    return [
      own,
      ...(value as ListItem[]).flatMap((item, index) =>
        placesOf(setting.schema.items ?? {}, item.form, placeIn(own, index)),
      ),
    ];
  });
}

/**
 * Sorts messages by the field they are shown under. One that belongs to no field
 * on the screen comes under `null`, so that it is never lost.
 */
export function sortProblems(
  problems: FormProblem[],
  places: string[],
): Map<string | null, string[]> {
  const sorted = new Map<string | null, string[]>();
  for (const { setting, message } of problems) {
    const place =
      places
        .filter((at) => setting === at || setting?.startsWith(`${at}.`))
        .sort((a, b) => b.length - a.length)[0] ?? null;
    const others = sorted.get(place) ?? [];
    if (!others.includes(message)) sorted.set(place, [...others, message]);
  }
  return sorted;
}

/** Whether a place is in an item of a list that nobody has touched since. */
export function isSameItem(before: Form, after: Form, place: string): boolean {
  const [name = "", index] = place.split(".");
  const itemIn = ({ values }: Form) => {
    const value = values[name];
    return Array.isArray(value) ? value[Number(index)] : undefined;
  };
  return itemIn(before) !== undefined && itemIn(before) === itemIn(after);
}

// ------------------------------------------------------------------ Saving

/**
 * Makes settings out of the form. The values of settings that are not shown are
 * left out, because nobody could see or mend them.
 */
export function saveForm(
  schema: DescribedSchema,
  form: Form,
  idOf: (stepName: string) => string | undefined,
): JsonObject {
  return settingsFrom(schema, form, (text) => withStepIds(text, idOf));
}

function settingsFrom(
  schema: DescribedSchema,
  form: Form,
  toIds: Translate,
): JsonObject {
  const required = (schema.required ?? []) as Json[];
  const settings = shownSettings(schema, form).flatMap((setting) => {
    const value = form.values[setting.name] ?? "";
    const saved = savedValue(setting, value, toIds);
    // An empty text only counts for a setting that expects one.
    const isMissing =
      saved === undefined ||
      (saved === "" &&
        schema.properties !== undefined &&
        setting.schema.default === undefined &&
        !required.includes(setting.name));
    return isMissing ? [] : [[setting.name, saved] as const];
  });
  return { ...form.hidden, ...Object.fromEntries(settings) };
}

function savedValue(
  { schema, field }: Setting,
  value: FormValue,
  toIds: Translate,
): Json | undefined {
  switch (field.kind) {
    case "yes-no":
      return value === true;
    case "number": {
      const text = toIds(String(value).trim());
      return /^-?(\d+\.?\d*|\.\d+)$/.test(text)
        ? Number(text)
        : text || undefined;
    }
    case "choices":
      return Object.keys(field.names).filter((name) =>
        (value as string[]).includes(name),
      );
    case "name-and-value":
      return recordOf(value as Row[], toIds);
    case "sheet-columns":
      // A column without a value is one that the step leaves alone.
      return recordOf(
        (value as Row[]).filter(({ value }) => value.trim() !== ""),
        toIds,
      );
    case "json":
      return jsonFrom(value as JsonValue, toIds);
    case "list":
    case "row-match":
    case "colour-rules":
      return (value as ListItem[]).map(({ form }) => {
        const saved = settingsFrom(schema.items ?? {}, form, toIds);
        return schema.items?.properties ? saved : (saved[ITSELF] ?? "");
      });
    default:
      return toIds(value as string);
  }
}

const isBlank = ({ name, value }: Row) =>
  name.trim() === "" && value.trim() === "";

const recordOf = (rows: Row[], toIds: Translate): JsonObject =>
  Object.fromEntries(
    rows
      .filter((row) => !isBlank(row))
      .map(({ name, value, saved }) => [
        name.trim(),
        // Null is a value too.
        saved === undefined ? toIds(value) : saved,
      ]),
  );

function jsonFrom(
  { mode, rows, text, isData }: JsonValue,
  toIds: Translate,
): Json | undefined {
  if (mode === "fields") {
    const record = recordOf(rows, toIds);
    return Object.keys(record).length > 0 ? record : undefined;
  }
  if (text.trim() === "") return undefined;
  // `problemsInForm` has refused a text that cannot be read.
  return isData ? JSON.parse(toIds(text)) : toIds(text);
}

/** What would be lost by saving, so the person must mend it first. */
export function problemsInForm(
  schema: DescribedSchema,
  form: Form,
  place = "",
): FormProblem[] {
  return shownSettings(schema, form).flatMap((shown): FormProblem[] => {
    const { name, schema: inner, field } = asAsked(shown, form);
    const setting = placeIn(place, name);
    const value = form.values[name];
    if (field.kind === "words" && wordsIn(String(value)).length === 0) {
      return [{ setting, message: "Add at least one option." }];
    }
    if (field.kind === "date" && !isDateValue(String(value))) {
      return [{ setting, message: "Enter a valid date, such as 24/12/2026." }];
    }
    if (isRecordOfTexts(field)) {
      return problemsInRows(setting, value as Row[]);
    }
    if (field.kind === "json") {
      const { mode, rows, text, isData } = value as JsonValue;
      if (mode === "fields") return problemsInRows(setting, rows);
      if (!isData || text.trim() === "") return [];
      if (!isJson(text)) {
        return [{ setting, message: "This is not correct JSON." }];
      }
      const rounded = roundedIn(text);
      return rounded
        ? [
            {
              setting,
              message: `The number ${rounded} is too long and would be rounded. Put it in quotes.`,
            },
          ]
        : [];
    }
    if (isList(field)) {
      return (value as ListItem[]).flatMap((item, index) =>
        problemsInForm(inner.items ?? {}, item.form, placeIn(setting, index)),
      );
    }
    return [];
  });
}

function problemsInRows(setting: string, rows: Row[]): FormProblem[] {
  const names = rows
    .filter((row) => !isBlank(row))
    .map(({ name }) => name.trim());
  const repeated = names.filter(
    (name, index) => name !== "" && names.indexOf(name) < index,
  );
  return [
    ...(names.includes("")
      ? [{ setting, message: "Give each value a name." }]
      : []),
    ...[...new Set(repeated)].map((name) => ({
      setting,
      message: `Two of them have the name “${name}”.`,
    })),
  ];
}

/** The first number in a JSON text that would not stay exact, or null. */
function roundedIn(json: string): string | null {
  const numbers =
    json.replace(/"(?:[^"\\]|\\.)*"/g, "").match(/\d[\d.eE+-]*/g) ?? [];
  // `1.0` and `1e2` are only written in another way.
  const digits = (number: string) =>
    number
      .replace(/e.*$/i, "")
      .replace(".", "")
      .replace(/^0+|0+$/g, "");
  return (
    numbers.find((text) => digits(text) !== digits(`${Number(text)}`)) ?? null
  );
}

function isJson(text: string): boolean {
  try {
    JSON.parse(text);
    return true;
  } catch {
    return false;
  }
}
