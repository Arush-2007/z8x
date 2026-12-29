import type { ResourceChange } from "@z8x/core/contracts";
import { hashOf } from "./hash";

/** The name of a spreadsheet for everything that watches it or writes to it. */
export const resourceOf = (spreadsheetId: string) =>
  `google-sheets:${spreadsheetId}`;

/**
 * One cell as steps report it and as the trigger finds it. Both must write it the
 * same way, or a workflow would not know its own rows.
 *
 * @param row counted from 1, as the spreadsheet does
 * @param column counted from 0
 */
export const cellChange = (
  spreadsheetId: string,
  sheetId: number,
  row: number,
  column: number,
  value: string,
): ResourceChange => ({
  resource: resourceOf(spreadsheetId),
  place: `${sheetId}:${row}:${column}`,
  value,
});

/**
 * A row that is gone. The trigger keeps only a hash of each cell, so that is all
 * that both know of it. Its number says nothing: other rows may have moved up.
 *
 * @param cells the hash of each cell that it had
 */
export const rowGone = (
  spreadsheetId: string,
  sheetId: number,
  cells: readonly number[],
): ResourceChange => {
  // Without the empty ones at the end, because a column may be new.
  const last = cells.findLastIndex((cell) => cell !== 0);
  const row = cells.slice(0, last + 1).join();
  return {
    resource: resourceOf(spreadsheetId),
    place: `${sheetId}:gone:${hashOf(row)}`,
    value: row,
  };
};

/** 0 for `A`, and 26 for `AA`. */
const columnOf = (letters: string) =>
  [...letters].reduce(
    (sum, letter) => sum * 26 + letter.charCodeAt(0) - 64,
    0,
  ) - 1;

/** Reads where a range such as `'My tab'!B12:D13` begins. */
export function startOf(
  range: string,
): { title: string; column: number; row: number } | null {
  const found = /^(?:(.*)!)?([A-Z]+)(\d+)?(?::.*)?$/s.exec(range);
  if (!found) return null;
  const [, title = "", letters = "", row = "1"] = found;
  return {
    title: unquoted(title),
    column: columnOf(letters),
    row: Number(row),
  };
}

const unquoted = (title: string) =>
  title.startsWith("'") ? title.slice(1, -1).replaceAll("''", "'") : title;

/** A tab's name may hold spaces and signs, so it is always quoted. */
export const quoted = (title: string) => `'${title.replaceAll("'", "''")}'`;
