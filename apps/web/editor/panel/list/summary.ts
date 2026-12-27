import type { Json, JsonObject } from "@z8x/core/contracts";
import type { DescribedSchema, ShowWhen } from "@z8x/core/node-format";
import { asText } from "@z8x/core/references";

/**
 * What an item of a list does, in one line, such as “UPPER CASE · only letters and
 * digits”. Each setting brings its own words, in `summary`.
 *
 * @param item as it is saved
 * @param schema of one item
 */
export function summaryOf(item: JsonObject, schema: DescribedSchema): string {
  const properties = schema.properties ?? {};
  const valueIn = (name: string) =>
    item[name] ?? (properties[name]?.default as Json | undefined);
  const holds = ({ setting, values }: ShowWhen) => {
    const value = valueIn(setting);
    return (Array.isArray(value) ? value : [value]).some((one) =>
      values.some((wanted) => wanted === one),
    );
  };

  const parts = Object.entries(properties).flatMap(([name, { field }]) => {
    if (!field?.summary) return [];
    const { summary, showWhen, unusedWhen } = field;
    if (showWhen && !holds(showWhen)) return [];
    if (unusedWhen?.every(holds)) return [];
    const value = valueIn(name) ?? "";
    const isChanged =
      JSON.stringify(value) !== JSON.stringify(properties[name]?.default);
    const names =
      field.kind === "choice" || field.kind === "choices" ? field.names : {};
    const words = (Array.isArray(value) ? value : [value])
      .map((one) => names[asText(one)] ?? asText(one))
      .filter(Boolean)
      .join(", ");
    if (words === "" || !(isChanged || summary.isAlwaysSaid)) return [];
    const isInside = Object.keys(names).length > 0 && summary.text !== "{}";
    // Not `replace` with a text, because `$` has a meaning there.
    return summary.text.replace("{}", () =>
      isInside ? words.toLowerCase() : words,
    );
  });
  return parts
    .map((part, index) => (index === 0 ? capitalized(part) : part))
    .join(" · ");
}

export const capitalized = (text: string): string =>
  text.charAt(0).toUpperCase() + text.slice(1);
