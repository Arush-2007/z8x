import type { ResourceChange } from "@z8x/core/contracts";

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

/** `A` for 0, and `AA` for 26. */
export function letterOf(column: number): string {
  const rest = Math.floor(column / 26);
  const last = String.fromCharCode(65 + (column % 26));
  return rest === 0 ? last : letterOf(rest - 1) + last;
}

/** The opposite: 26 for `AA`. */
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
