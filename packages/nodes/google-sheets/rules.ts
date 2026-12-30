import type { GridRange } from "../shared/google-sheets/spreadsheet";
import { columnAt } from "../shared/google-sheets/table";
import {
  type Below,
  type Condition,
  formulaOf,
  isFilled,
  literal,
  withCells,
} from "./formulas";
import type { ColourRule, RuleStyle } from "./google-rules";
import { hasLook, type Settings } from "./settings";

/** Always true, and people can read it in Google Sheets. */
const markWith = (text: string) => `N(${literal(text)})=0`;

/**
 * Stands in every rule that this step makes. Google gives a rule no id, so this is
 * how the step knows its own ones again, and leaves those of other steps alone.
 */
export async function markOf(stepId: string): Promise<string> {
  const hash = await crypto.subtle.digest(
    "SHA-256",
    new TextEncoder().encode(stepId),
  );
  // Short, because people see it. A tab never has that many steps.
  const short = [...new Uint8Array(hash, 0, 4)].map((byte) =>
    byte.toString(16).padStart(2, "0"),
  );
  return markWith(`Set by Guideboard, step ${short.join("")}`);
}

export const hasMark = ({ formula }: ColourRule, mark: string) =>
  formula?.includes(mark) === true;

interface Tab extends Below {
  sheetId: number;
}

/**
 * What Google should keep for a tab with these columns, the strongest first.
 * Google shows only the first of two that fit the same cell.
 */
export const rulesFor = (
  { rowFormats, columnFormats }: Pick<Settings, "rowFormats" | "columnFormats">,
  tab: Tab,
  mark: string,
): ColourRule[] => [
  ...rowFormats
    // Underline and capitals alone are nothing that Google keeps up to date.
    .filter(hasLook)
    .map(({ rows, conditions, formula, ...one }) => {
      const matching = conditions as Condition[];
      const questions =
        rows === "matching"
          ? matching.map((condition) => formulaOf(condition, tab))
          : rows === "formula"
            ? [`(${withCells(formula, tab)})`]
            : [];
      return ruleFor(one, questions, tab, mark, rows === "heading");
    }),
  // Below those of the rows, which are stronger.
  ...columnFormats
    .filter(hasLook)
    .map(({ column, ...one }) =>
      ruleFor({ ...one, columns: [column] }, [], tab, mark),
    ),
];

function ruleFor(
  {
    columns: chosen,
    background,
    textColour,
    bold,
    italic,
    strikethrough,
  }: RuleStyle & { columns: string[] },
  questions: string[],
  { sheetId, columns, firstRow }: Tab,
  mark: string,
  isHeading = false,
): ColourRule {
  return {
    ranges: spansOf(chosen, columns).map(([start, end]) => ({
      sheetId,
      startRowIndex: isHeading ? firstRow - 2 : firstRow - 1,
      // Without an end, so that rows which are added later belong to it as well.
      ...(isHeading && { endRowIndex: firstRow - 1 }),
      startColumnIndex: start,
      endColumnIndex: end,
    })),
    formula: `=AND(${[
      mark,
      ...(isHeading ? [] : [isFilled({ columns, firstRow })]),
      ...questions,
    ].join(",")})`,
    style: { background, textColour, bold, italic, strikethrough },
  };
}

/** Columns beside each other are one span. Each has a start, and an end after it. */
export function spansOf(
  chosen: readonly string[],
  columns: readonly string[],
): [number, number][] {
  if (chosen.length === 0) return [[0, columns.length]];
  const places = new Set(chosen.map((name) => columnAt(columns, name)));
  const spans: [number, number][] = [];
  for (const place of [...places].sort((a, b) => a - b)) {
    const last = spans.at(-1);
    if (last?.[1] === place) last[1]++;
    else spans.push([place, place + 1]);
  }
  return spans;
}

/** Whether a tab with so many rows already has these rules, in this order. */
export const areSame = (
  now: ColourRule[],
  wanted: ColourRule[],
  rows: number,
) => comparable(now, rows) === comparable(wanted, rows);

const comparable = (rules: ColourRule[], rows: number) =>
  JSON.stringify(rules.map((rule) => partsOf(rule, rows)));

const partsOf = ({ ranges, formula, style }: ColourRule, rows: number) => [
  formula,
  ranges.map((range: GridRange) => [
    range.startRowIndex ?? 0,
    // Google may write the last row where we left the end open.
    Math.min(range.endRowIndex ?? rows, rows),
    range.startColumnIndex ?? 0,
    range.endColumnIndex,
  ]),
  [style.background, style.textColour].map((colour) => colour.toLowerCase()),
  [style.bold, style.italic, style.strikethrough],
];
