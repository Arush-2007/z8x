import { columnsOf, findColumn } from "@z8x/core/columns";
import type { Json } from "@z8x/core/contracts";
import { PermanentError } from "@z8x/core/node-format";

/** A tab whose first row names the columns. */
export interface Table {
  columns: string[];
  /** Below the names, each as wide as `columns`. The first one is row 2. */
  rows: string[][];
}

/** Which row of the spreadsheet `rows[0]` is. */
export const FIRST_ROW = 2;

/** Google leaves out the empty cells at the end of a row, and empty rows at the end. */
export function tableOf(values: readonly Json[][]): Table {
  const columns = columnsOf(values[0] ?? []);
  const rows = values
    .slice(1)
    .map((row) => columns.map((_, index) => textOf(row[index])));
  while (rows.length > 0 && isBlank(rows.at(-1) ?? [])) rows.pop();
  return { columns, rows };
}

/** Whether there is something below a first row that names nothing. */
export const lacksNames = (values: readonly Json[][], { columns }: Table) =>
  columns.length === 0 && values.some((row) => row.length > 0);

/** Finds a column for a step that cannot go on without it. */
export function columnAt(columns: readonly string[], name: string): number {
  const found = findColumn(columns, name);
  if (found !== -1) return found;
  throw new PermanentError(
    `The tab has no column “${name}”. ${
      columns.length > 0
        ? `Its columns are ${columns.map((column) => `“${column}”`).join(", ")}`
        : "Its first row must name the columns"
    }`,
  );
}

export const asRecord = (
  columns: readonly string[],
  cells: readonly string[],
): Record<string, string> =>
  Object.fromEntries(columns.map((name, index) => [name, cells[index] ?? ""]));

export const isBlank = (cells: readonly string[]) =>
  cells.every((cell) => cell === "");

/** A spreadsheet keeps 15 digits. A sum may have more, such as 30.299999999999997. */
const DIGITS = 15;

export function textOf(value: Json | undefined): string {
  if (value === null || value === undefined) return "";
  if (typeof value === "number") {
    return String(Number(value.toPrecision(DIGITS)));
  }
  // As the spreadsheet writes it.
  return typeof value === "boolean"
    ? String(value).toUpperCase()
    : String(value);
}
