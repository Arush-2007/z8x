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

/**
 * Stands in every rule that this step makes, and is always true. Google gives a
 * rule no id, so this is how the step knows its own ones again. People can read it
 * in Google Sheets.
 */
const MARK = `N(${literal("Set by Guideboard")})=0`;

export const isOurs = ({ formula }: ColourRule) =>
  formula?.includes(MARK) ?? false;

/** What Google should keep, for a tab with these columns and so many rows. */
export function ruleFor(
  { rows, conditions, formula, columns: chosen, ...style }: Rule,
  tab: { sheetId: number; columns: readonly string[]; rowCount: number },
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
      endRowIndex: isHeading ? 1 : Math.max(tab.rowCount, FIRST_ROW),
      startColumnIndex: start,
      endColumnIndex: end,
    })),
    formula: `=AND(${[
      MARK,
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

/** Whether the tab already has these rules, in this order. */
export const areSame = (a: ColourRule[], b: ColourRule[]) =>
  JSON.stringify(a.map(comparable)) === JSON.stringify(b.map(comparable));

const comparable = ({ ranges, formula, style }: ColourRule) => [
  formula,
  ranges.map((range: GridRange) => [
    range.startRowIndex ?? 0,
    range.endRowIndex,
    range.startColumnIndex ?? 0,
    range.endColumnIndex,
  ]),
  [style.background, style.textColour].map((colour) => colour.toLowerCase()),
  [style.bold, style.italic, style.strikethrough],
];
