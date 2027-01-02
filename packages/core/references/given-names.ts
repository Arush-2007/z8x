import type { Json, JsonObject } from "../contracts/json";
import type { DescribedSchema, ShowWhen } from "../node-format/field";
import { asText, fieldOf } from "./resolve";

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
): string[] {
  if (namesWhile && isSet(namesWhile, input, settings)) {
    const names = namesWhile.names.flatMap((name) =>
      filledIn(name, input, settings),
    );
    return [...new Set(names)];
  }
  const names = namesFrom ? fieldOf(settings, namesFrom) : null;
  return Array.isArray(names) ? names.map(String) : [];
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
