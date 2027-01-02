import type { Json, JsonObject } from "../contracts/json";
import type { DescribedSchema, ShowWhen } from "../node-format/field";
import { asText, fieldOf } from "./resolve";

/** A name in a record, such as a column of a sheet. */
export interface GivenName {
  name: string;
  /** What people read. It is another one only if the name is an id. */
  title: string;
  /** It was deleted in the app. */
  isGone: boolean;
}

/**
 * The names in a record that a step gives, as far as its settings tell them, such
 * as the columns of a sheet.
 *
 * @param field one that the node's output describes
 * @param input describes the settings
 */
export function namesGivenIn(
  { namesFrom, namesWhile }: DescribedSchema,
  input: DescribedSchema,
  settings: JsonObject,
): GivenName[] {
  if (namesWhile && isSet(namesWhile, input, settings)) {
    const names = namesWhile.names.flatMap((name) =>
      filledIn(name, input, settings),
    );
    return [...new Set(names)].map(asGiven);
  }
  const names = namesFrom ? fieldOf(settings, namesFrom) : null;
  return Array.isArray(names) ? names.map(asGiven) : [];
}

function asGiven(entry: Json): GivenName {
  if (entry === null || typeof entry !== "object" || Array.isArray(entry)) {
    const name = String(entry);
    return { name, title: name, isGone: false };
  }
  const { id, title, isGone } = entry;
  return { name: asText(id), title: asText(title), isGone: isGone === true };
}

/**
 * What a step gave, for people to read: in a record whose names are ids, each one
 * has its title instead, and the list of the titles is left out.
 */
export function withTitles(
  item: JsonObject,
  { properties = {} }: DescribedSchema,
): JsonObject {
  const read = { ...item };
  for (const [field, { titlesIn }] of Object.entries(properties)) {
    const record = item[field];
    if (!titlesIn || !isRecord(record)) continue;
    const listed = item[titlesIn];
    const names = Array.isArray(listed) ? listed.map(asGiven) : [];
    const known = new Set(names.map(({ name }) => name));
    read[field] = Object.fromEntries([
      ...names.flatMap(({ name, title }) =>
        Object.hasOwn(record, name) ? [[title, record[name] ?? null]] : [],
      ),
      ...Object.entries(record).filter(([name]) => !known.has(name)),
    ]);
    delete read[titlesIn];
  }
  return read;
}

const isRecord = (value: Json | undefined): value is JsonObject =>
  value !== null && typeof value === "object" && !Array.isArray(value);

/**
 * What people call the field at a path of what a step gives, such as a question
 * of a form. Undefined if nothing says it.
 */
export function titleOfField(
  path: string,
  { input, output }: { input: DescribedSchema; output: DescribedSchema },
  settings: JsonObject,
): string | undefined {
  const { properties = {} } = output;
  if (Object.hasOwn(properties, path)) return properties[path]?.title;
  for (const [field, inner] of Object.entries(properties)) {
    if (!inner.titlesIn || !path.startsWith(`${field}.`)) continue;
    const name = path.slice(field.length + 1);
    return namesGivenIn(inner, input, settings).find((one) => one.name === name)
      ?.title;
  }
}

/** Whether a setting has one of these values. `input` describes the settings. */
export const isSet = (
  { setting, values }: ShowWhen,
  input: DescribedSchema,
  settings: JsonObject,
): boolean => {
  const now = valueHeld(setting, input, settings);
  return values.some((value) => value === now);
};

/**
 * What a setting holds. A new step has none saved yet, so there it is what the
 * panel starts with: the default, or the first choice.
 */
export function valueHeld(
  setting: string,
  { properties = {} }: DescribedSchema,
  settings: JsonObject,
): Json | undefined {
  const described = properties[setting];
  return (
    settings[setting] ??
    described?.default ??
    (described?.enum as Json[] | undefined)?.[0]
  );
}

/** One name for each entry of the list that it uses, and none while one is empty. */
function filledIn(
  name: string,
  { properties = {} }: DescribedSchema,
  settings: JsonObject,
): string[] {
  const [, list] = /\{(\w+)\.\w+\}/.exec(name) ?? [];
  const entries = list ? settings[list] : [settings];
  if (!Array.isArray(entries)) return [];
  const described = list ? properties[list]?.items?.properties : properties;
  return entries.flatMap((entry) => {
    let isEmpty = false;
    const filled = name.replace(/\{(?:\w+\.)?(\w+)\}/g, (_, setting) => {
      const value = (entry as JsonObject | null)?.[setting];
      const text = inWords(value, described?.[setting]);
      isEmpty ||= text === "";
      return text;
    });
    return isEmpty ? [] : [filled];
  });
}

function inWords(value: Json | undefined, described?: DescribedSchema): string {
  const text = asText(value ?? described?.default).trim();
  const { field } = described ?? {};
  return field?.kind === "choice" ? (field.names[text] ?? text) : text;
}
