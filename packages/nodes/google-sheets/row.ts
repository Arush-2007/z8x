import { PermanentError } from "@z8x/core/node-format";
import { columnAt, isBlank } from "../shared/google-sheets/table";
import { asTyped } from "../shared/google-sheets/typed";
import type { Settings } from "./settings";

/** What a step writes into each column. Null for one that it does not name. */
export function valuesOf(
  columns: string[],
  values: Record<string, string>,
): (string | null)[] {
  const row: (string | null)[] = columns.map(() => null);
  for (const [name, value] of Object.entries(values)) {
    if (name.trim() !== "") row[columnAt(columns, name)] = asTyped(value);
  }
  return row;
}

/**
 * A new row, with its serial numbers.
 *
 * @param rows what the tab holds, with the rows that were added before this one
 */
export function newRow(
  columns: string[],
  { values, serialNumbers }: Pick<Settings, "values" | "serialNumbers">,
  rows: readonly string[][],
): (string | null)[] {
  const row = valuesOf(columns, values);
  // An empty row cannot be found again, and the next one would take its place.
  if (isBlank(row.map((cell) => cell?.trim() ?? ""))) {
    throw new PermanentError("Every value is empty, so there is no row to add");
  }
  for (const { column, start } of serialNumbers) {
    const at = columnAt(columns, column);
    const next = Math.max(Number(start), highestIn(rows, at) + 1);
    // Google keeps only 15 digits of a number, so the next ones would be the same.
    if (next > HIGHEST) {
      throw new PermanentError(
        `“${column}” already has the highest serial number there can be. Look for a wrong number in this column`,
      );
    }
    // As long as the first one: after 0001 comes 0002. `asTyped` keeps the zeros.
    row[at] = asTyped(String(next).padStart(start.length, "0"));
  }
  return row;
}

const HIGHEST = 999_999_999_999_999;

/** The highest whole number in a column. Other texts do not count. */
function highestIn(rows: readonly string[][], column: number): number {
  let highest = 0;
  for (const cells of rows) {
    const cell = cells[column]?.trim() ?? "";
    if (/^\d{1,15}$/.test(cell)) highest = Math.max(highest, Number(cell));
  }
  return highest;
}
