import type {
  ColourRule,
  GridRange,
  RuleStyle,
} from "../shared/google-sheets/spreadsheet";
import { columnAt, FIRST_ROW } from "../shared/google-sheets/table";
import {
  type Condition,
  formulaOf,
  isFilled,
  literal,
  withCells,
} from "./formulas";

/** One rule, as the settings describe it. */
export interface Rule extends RuleStyle {
  rows: "matching" | "every" | "heading" | "formula";
  conditions: Condition[];
  formula: string;
  /** Empty for the whole row. */
  columns: string[];
}

/** Always true, and people can read it in Google Sheets. */
const markWith = (text: string) => `N(${literal(text)})=0`;

/** From before a rule named its step. The first step that finds one takes it. */
const OLD_MARK = markWith("Set by Guideboard");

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
  formula !== null && [mark, OLD_MARK].some((one) => formula.includes(one));

/** What Google should keep, for a tab with these columns. */
export function ruleFor(
  { rows, conditions, formula, columns: chosen, ...style }: Rule,
  tab: { sheetId: number; columns: readonly string[] },
  mark: string,
): ColourRule {
  const { columns } = tab;
  const questions = {
    matching: () => conditions.map((one) => formulaOf(one, columns)),
    formula: () => [`(${withCells(formula, columns)})`],
    every: () => [],
    heading: () => [],
  }[rows]();
  const isHeading = rows === "heading";
  return {
    ranges: spansOf(chosen, columns).map(([start, end]) => ({
      sheetId: tab.sheetId,
      startRowIndex: isHeading ? 0 : FIRST_ROW - 1,
      // Without an end, so that rows which are added later belong to it as well.
      ...(isHeading && { endRowIndex: 1 }),
      startColumnIndex: start,
      endColumnIndex: end,
    })),
    formula: `=AND(${[
      mark,
      ...(isHeading ? [] : [isFilled(columns)]),
      ...questions,
    ].join(",")})`,
    style,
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
