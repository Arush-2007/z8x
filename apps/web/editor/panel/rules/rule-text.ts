import { columnsInFormula, findColumn, formulaParts } from "@z8x/core/columns";
import type { Json, JsonObject } from "@z8x/core/contracts";
import type {
  ColourRuleSettings,
  DescribedSchema,
} from "@z8x/core/node-format";

type Style = Pick<
  ColourRuleSettings,
  "background" | "textColour" | "bold" | "italic" | "strikethrough"
>;

const asObject = (value: Json | undefined): JsonObject =>
  value && typeof value === "object" && !Array.isArray(value) ? value : {};
const textIn = (value: Json | undefined) =>
  typeof value === "string" ? value : "";
const listIn = (value: Json | undefined): Json[] =>
  Array.isArray(value) ? value : [];

/** A saved rule, whatever is missing in it. */
export function ruleIn(saved: Json): ColourRuleSettings {
  const rule = asObject(saved);
  const rows = textIn(rule.rows);
  return {
    name: textIn(rule.name).trim(),
    rows:
      rows === "every" || rows === "heading" || rows === "formula"
        ? rows
        : "matching",
    conditions: listIn(rule.conditions).map((one) => {
      const { column, operator, compareTo } = asObject(one);
      return {
        column: textIn(column),
        operator: textIn(operator),
        compareTo: textIn(compareTo),
      };
    }),
    formula: textIn(rule.formula),
    columns: listIn(rule.columns).map(textIn).filter(Boolean),
    background: colourIn(rule.background),
    textColour: colourIn(rule.textColour),
    bold: rule.bold === true,
    italic: rule.italic === true,
    strikethrough: rule.strikethrough === true,
  };
}

const COLOUR = /^#[0-9a-f]{6}$/i;
/** A colour as it is saved, or an empty text for anything else. */
export const colourIn = (value: Json | undefined): string =>
  COLOUR.test(textIn(value)) ? textIn(value).toUpperCase() : "";

/** The columns that a rule looks at. */
export const askedColumns = (rule: ColourRuleSettings): string[] =>
  rule.rows === "matching"
    ? rule.conditions.map(({ column }) => column)
    : rule.rows === "formula"
      ? columnsInFormula(rule.formula)
      : [];

/** A column that the rule names and the tab does not have, if there is one. */
export const missingColumn = (
  rule: ColourRuleSettings,
  columns: readonly string[],
): string | undefined =>
  columns.length === 0
    ? undefined
    : [...askedColumns(rule), ...rule.columns].find(
        (name) => name.trim() !== "" && findColumn(columns, name) === -1,
      );

const SIGNS: Record<string, string> = { greater_than: ">", less_than: "<" };

/**
 * Which rows a rule is for, such as “TOTAL AMOUNT > 0 and PAID AMOUNT > 0”.
 *
 * @param schema of the list of rules
 */
export function ruleInWords(
  { rows, conditions, formula }: ColourRuleSettings,
  schema: DescribedSchema,
): string {
  const settings = schema.items?.properties;
  if (rows === "formula") {
    return formulaParts(formula)
      .map(({ text, column }) => column ?? text)
      .join("")
      .trim();
  }
  if (rows === "matching") {
    const field = settings?.conditions?.items?.properties?.operator?.field;
    const names = field?.kind === "choice" ? field.names : {};
    return conditions
      .filter(({ column }) => column !== "")
      .map(({ column, operator, compareTo }) => {
        const sign = SIGNS[operator];
        if (sign) return `${column} ${sign} ${compareTo}`;
        const words = `${column} ${(names[operator] ?? "").toLowerCase()}`;
        if (operator.endsWith("empty")) return words;
        return operator === "before" || operator === "after"
          ? `${words} ${compareTo}`
          : `${words} “${compareTo}”`;
      })
      .join(" and ");
  }
  const field = settings?.rows?.field;
  return field?.kind === "choice" ? (field.names[rows] ?? "") : "";
}

/** How it looks, such as “background #B8E3CE, bold”. */
export const lookInWords = (style: Style): string =>
  [
    style.background && `background ${style.background}`,
    style.textColour && `text ${style.textColour}`,
    style.bold && "bold",
    style.italic && "italic",
    style.strikethrough && "strikethrough",
  ]
    .filter(Boolean)
    .join(", ");

/** What Google writes with while no colour is chosen. */
export const AUTOMATIC = "#24272B";

/** The same for a browser. A cell of a sheet is white, also on a dark page. */
export const cssOf = (style: Style) => ({
  backgroundColor: style.background || "#FFFFFF",
  color: style.textColour || AUTOMATIC,
  fontWeight: style.bold ? 700 : undefined,
  fontStyle: style.italic ? "italic" : undefined,
  textDecoration: style.strikethrough ? "line-through" : undefined,
});

export const NO_STYLE: Style = {
  background: "",
  textColour: "",
  bold: false,
  italic: false,
  strikethrough: false,
};

export const hasStyle = (style: Style): boolean => lookInWords(style) !== "";

/** Whether a rule colours this column. */
export const isColoured = (
  { columns: chosen }: ColourRuleSettings,
  column: string,
): boolean => chosen.length === 0 || findColumn(chosen, column) !== -1;

/**
 * Some columns that show what a rule does: first those that it colours or looks
 * at, then others until there are enough. In the order of the tab.
 */
export function columnsToShow(
  rule: ColourRuleSettings,
  columns: readonly string[],
  most = 4,
): string[] {
  const named = [...askedColumns(rule), ...rule.columns].flatMap((name) => {
    const column = columns[findColumn(columns, name)];
    return column === undefined ? [] : column;
  });
  const chosen = new Set([...named, ...columns]);
  const first = [...chosen].slice(0, most);
  return columns.filter((column) => first.includes(column));
}

/** The same list with one item in another place. */
export function moved<Item>(items: Item[], from: number, to: number): Item[] {
  const next = [...items];
  next.splice(to, 0, ...next.splice(from, 1));
  return next;
}
