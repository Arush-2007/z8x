import type { Json, JsonObject, WorkflowStep } from "@z8x/core/contracts";
import type {
  DescribedSchema,
  Field,
  NodeDescription,
} from "@z8x/core/node-format";
import { INPUTS, replaceReferences, titleOfField } from "@z8x/core/references";
import {
  cronToPreset,
  WEEKDAYS,
} from "../../editor/panel/fields/schedule-presets";

/** One setting, as people read it. */
export interface Setting {
  title: string;
  value: string;
  /** Written by a person line by line, such as code. */
  isCode?: true;
}

/** What a reference is called, such as “Orders sheet › Status”. */
export type NameReference = (stepId: string, path: string) => string;

/**
 * The settings of a step with their titles, for reading only. What is empty, and
 * what the panel does not show either, is left out.
 */
export function setupOf(
  settings: JsonObject,
  schema: DescribedSchema,
  nameOf: NameReference,
): Setting[] {
  const properties = schema.properties ?? {};
  const all = Object.fromEntries(
    Object.entries(properties).map(([name, one]) => [
      name,
      settings[name] ?? (one.default as Json | undefined) ?? null,
    ]),
  );
  return Object.entries(properties).flatMap(([name, one]): Setting[] => {
    const { field } = one;
    if (!field) return [];
    const title = titleOf(one, all) ?? name;
    if (!isShown(field, properties, all)) return [];
    const value = readable(all[name] ?? null, one, nameOf, () =>
      seenIn(all, seenBeside(name, properties)),
    );
    if (value === "") return [];
    return [
      {
        title,
        value,
        ...((field.kind === "code" || field.kind === "json") && {
          isCode: true,
        }),
      },
    ];
  });
}

/** Some lists of columns have another title for some of what a node does. */
function titleOf({ title, field }: DescribedSchema, all: JsonObject) {
  const some = field?.kind === "sheet-columns" ? field.someOnly : undefined;
  return some?.values.includes(all[some.setting] as string)
    ? some.title
    : title;
}

/** Also hides what belongs to a setting that is hidden itself. */
function isShown(
  { showWhen }: Field,
  properties: Record<string, DescribedSchema>,
  all: JsonObject,
): boolean {
  if (!showWhen) return true;
  const { setting, values } = showWhen;
  const other = properties[setting]?.field;
  return (
    values.includes(all[setting] as string) &&
    (!other || isShown(other, properties, all))
  );
}

function readable(
  value: Json,
  schema: DescribedSchema,
  nameOf: NameReference,
  seen: () => { file: string; tab: string },
): string {
  const { field } = schema;
  if (value === null || !field) return "";
  const text = (one: Json) => withNames(one, nameOf);
  switch (field.kind) {
    case "choice":
      return field.names[String(value)] ?? String(value);
    case "yes-no":
    case "text-style":
      return value === true ? "Yes" : "";
    case "schedule":
      return scheduleInWords(String(value));
    case "google-sheet":
    case "google-form":
      return seen().file || text(value);
    case "sheet-tab":
      return seen().tab || text(value);
    case "name-and-value":
    case "sheet-columns":
      return Object.entries(asObject(value))
        .filter(([name]) => name.trim() !== "")
        .map(([name, one]) => `${name}: ${text(one)}`)
        .join("\n");
    case "row-match":
      return eachOf(value)
        .map((one) =>
          [text(asObject(one).column ?? ""), question(one, schema, nameOf)]
            .join(" ")
            .trim(),
        )
        .join("\n");
    case "list":
      return eachOf(value)
        .map((one) => {
          if (typeof one !== "object" || one === null) return text(one);
          const { items } = schema;
          if (items?.properties && !items.properties.operator) {
            return setupOf(asObject(one), items, nameOf)
              .map(
                ({ title, value }) =>
                  `${title}: ${value.replaceAll("\n", " and ")}`,
              )
              .join(", ");
          }
          const { name, value: asked } = asObject(one);
          const about = [
            asked === undefined ? "" : text(asked),
            question(one, schema, nameOf),
          ].join(" ");
          return name === undefined
            ? about.trim()
            : `${text(name)}: ${about.trim()}`;
        })
        .join("\n");
    default:
      return blankInWords(value) ?? text(value);
  }
}

/** Such as what stands between the lines of Combine items. */
const blankInWords = (value: Json): string | undefined =>
  typeof value !== "string" || value === "" || value.trim() !== ""
    ? undefined
    : value === "\n"
      ? "A new line"
      : value.includes("\n")
        ? "Empty lines"
        : "A space";

/** Such as “equals New”, for the shape that Condition and others share. */
function question(
  value: Json,
  { items }: DescribedSchema,
  nameOf: NameReference,
): string {
  const { operator, compareTo } = asObject(value);
  const field = items?.properties?.operator?.field;
  const words =
    field?.kind === "choice" ? field.names[String(operator)] : undefined;
  if (!words) return "";
  const asks = !String(operator).endsWith("empty");
  const other = asks ? withNames(compareTo ?? "", nameOf) : "";
  return `${words.toLowerCase()} ${other}`.trim();
}

function withNames(value: Json, nameOf: NameReference): string {
  const text =
    typeof value === "string" ? value : JSON.stringify(value, null, 2);
  return replaceReferences(
    text,
    ({ stepId, path }) => `[${nameOf(stepId, path)}]`,
  );
}

const asObject = (value: Json): JsonObject =>
  value && typeof value === "object" && !Array.isArray(value) ? value : {};
const eachOf = (value: Json): Json[] => (Array.isArray(value) ? value : []);

/** The setting that says what the panel saw, for a form, a spreadsheet or its tab. */
const seenBeside = (
  setting: string,
  properties: Record<string, DescribedSchema>,
): string | undefined =>
  Object.entries(properties).flatMap(([name, { field }]) => {
    const settings =
      field?.kind === "google-sheet"
        ? [name, field.tabSetting]
        : field?.kind === "google-form"
          ? [name]
          : [];
    return field && "seenSetting" in field && settings.includes(setting)
      ? field.seenSetting
      : [];
  })[0];

/** The names in a `SeenTab` or a `SeenForm`. Empty if nobody has looked. */
function seenIn(settings: JsonObject, name: string | undefined) {
  const seen = asObject((name && settings[name]) || null);
  const asName = (value: Json | undefined) =>
    typeof value === "string" ? value : "";
  return {
    file: asName(seen.spreadsheet ?? seen.form),
    tab: asName(seen.tab),
  };
}

export function scheduleInWords(cron: string): string {
  const preset = cronToPreset(cron);
  const two = (number: number) => String(number).padStart(2, "0");
  switch (preset.kind) {
    case "hourly":
      return `Every hour, at minute ${preset.minute}`;
    case "daily":
      return `Every day at ${two(preset.hour)}:${two(preset.minute)}`;
    case "weekly":
      return `Every ${WEEKDAYS[preset.weekday]} at ${two(preset.hour)}:${two(preset.minute)}`;
    case "custom":
      return preset.cron;
  }
}

/** Names a reference by the steps of a version and the titles of their nodes. */
export const referenceNames =
  (
    steps: WorkflowStep[],
    describe: (
      step: WorkflowStep,
    ) => Pick<NodeDescription, "input" | "output"> | undefined,
    inputs: { name: string; label: string }[],
  ): NameReference =>
  (stepId, path) => {
    if (stepId === INPUTS) {
      return inputs.find(({ name }) => name === path)?.label ?? path;
    }
    const step = steps.find(({ id }) => id === stepId);
    if (!step) return "a deleted step";
    const node = describe(step);
    const title = node && titleOfField(path, node, step.settings);
    const inside = title || path.split(".").slice(1).join(".") || path;
    return inside ? `${step.name} › ${inside}` : step.name;
  };
