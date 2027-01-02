import type { DescribedSchema } from "@z8x/core/node-format";
import type { CSSProperties } from "react";
import {
  type Form,
  ITSELF,
  type ListItem,
  type Setting,
  shownSettings,
} from "./form";
import { type PickerSource, stepAndField } from "./picker/picker-sources";
import { splitReferences, withLineBreaks } from "./picker/variable-field";

/** In one line of text, a reference is only the name of its field. */
const inWords = (text: string, sources: PickerSource[]): string =>
  splitReferences(text)
    .map(({ text, isReference }) =>
      isReference
        ? stepAndField(withLineBreaks(text.slice(2, -2)).trim(), sources).field
        : text,
    )
    .join("");

/** Such as “Status equals New + 1 more”, or nothing while none is filled in. */
export function conditionsInWords(
  { schema }: Setting,
  items: ListItem[],
  sources: PickerSource[],
): string {
  const [first, ...more] = items.flatMap(({ form }) => {
    const [about, operator, compareTo] = shownSettings(
      schema.items ?? {},
      form,
    ).filter(({ field }) => field.group === undefined);
    const textOf = (setting: Setting | undefined) =>
      setting ? String(form.values[setting.name] ?? "") : "";
    if (!about || textOf(about).trim() === "") return [];
    const words =
      operator?.field.kind === "choice"
        ? operator.field.names[textOf(operator)]
        : undefined;
    return [
      textOf(about),
      words?.toLowerCase(),
      inWords(textOf(compareTo), sources),
    ]
      .filter(Boolean)
      .join(" ");
  });
  if (first === undefined) return "";
  return more.length > 0 ? `${first} + ${more.length} more` : first;
}

/** What one setting says in a line that sums up several. */
function valueInWords(
  setting: Setting,
  form: Form,
  sources: PickerSource[],
): string {
  const { schema, field, name } = setting;
  const value = form.values[name];
  if (field.kind === "row-match") {
    return conditionsInWords(setting, value as ListItem[], sources);
  }
  if (field.kind === "list") {
    const names = (value as ListItem[]).map(({ form }) => {
      const [first] = shownSettings(schema.items ?? {}, form);
      return String(form.values[first?.name ?? ITSELF] ?? "");
    });
    return names.filter((name) => name.trim() !== "").join(", ");
  }
  if (field.kind === "choice") {
    const option = String(value);
    return field.short?.[option] ?? field.names[option] ?? option;
  }
  return typeof value === "string" ? inWords(value, sources) : "";
}

/** What a line of Options says about the settings in its card. */
export function cardInWords(
  settings: Setting[],
  form: Form,
  sources: PickerSource[],
): string {
  const conditions = settings.find(({ field }) => field.kind === "row-match");
  if (conditions) {
    return valueInWords(conditions, form, sources) || "Add a condition";
  }
  return (
    settings
      .map((setting) => valueInWords(setting, form, sources))
      .filter(Boolean)
      .join(" · ") || "Off"
  );
}

/** Kinds that say what an item is about, and not only what it is like. */
const ABOUT = ["sheet-column", "row-match", "long-text"];

/** What the line of one item says: what it is about, and what is set for it. */
export function itemInWords(
  schema: DescribedSchema,
  form: Form,
  sources: PickerSource[],
): { title: string; about: string } {
  const shown = shownSettings(schema, form);
  const wordsOf = (setting: Setting | undefined) =>
    setting ? valueInWords(setting, form, sources) : "";
  const about = shown.find(({ field }) => ABOUT.includes(field.kind));
  const kind = wordsOf(shown.find(({ field }) => field.kind === "choice"));
  if (about) {
    return {
      title:
        wordsOf(about) ||
        (about.field.kind === "sheet-column" ? "Choose a column" : "New"),
      about: kind,
    };
  }
  const parts = shown.find(({ field }) => field.kind === "list");
  return { title: kind, about: wordsOf(parts) || "Every column" };
}

export const isColour = (text: string): boolean => /^#[0-9a-f]{6}$/i.test(text);

const CSS: Record<string, CSSProperties> = {
  bold: { fontWeight: 700 },
  italic: { fontStyle: "italic" },
  capitals: { textTransform: "uppercase" },
};

/** What a cell looks like with the settings of an item. */
export function exampleOf(
  schema: DescribedSchema,
  form: Form,
): { text: string; style: CSSProperties } {
  const shown = shownSettings(schema, form);
  const exampleFor = ({ name, field }: Setting): string => {
    const value = String(form.values[name] ?? "");
    if (field.kind !== "choice") return value;
    return (field.examples?.[value] ?? "").replace(/\{(\w+)\}/g, (_, other) => {
      const beside = shown.find(({ name }) => name === other);
      return beside ? exampleFor(beside) : "";
    });
  };
  const first = shown.find(
    ({ field }) => field.kind === "choice" && field.examples,
  );
  const on = shown.flatMap(({ name, field }) =>
    field.kind === "text-style" && form.values[name] === true
      ? field.style
      : [],
  );
  const lines = [
    on.includes("underline") && "underline",
    on.includes("strikethrough") && "line-through",
  ].filter(Boolean);
  const colours = shown.map(({ name, field }) => {
    const colour = String(form.values[name] ?? "").trim();
    return field.kind === "colour" && isColour(colour)
      ? { [field.of === "text" ? "color" : "backgroundColor"]: colour }
      : {};
  });
  return {
    text: first ? exampleFor(first) : "",
    style: {
      ...Object.assign({}, ...on.map((style) => CSS[style])),
      ...(lines.length > 0 && { textDecorationLine: lines.join(" ") }),
      ...Object.assign({}, ...colours),
    },
  };
}
