import type { Json } from "@z8x/core/contracts";
import { PermanentError } from "@z8x/core/node-format";
import { letterOf } from "./places";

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

/**
 * The names of the columns. One without a name gets its letter, and a name that
 * stands there twice gets a number, so that every column can be reached. What is
 * to the right of the last name does not belong to the table.
 */
export function columnsOf(firstRow: readonly Json[]): string[] {
  const names = firstRow.map((name) => textOf(name).trim());
  const width = names.findLastIndex((name) => name !== "") + 1;
  const used = new Set<string>();
  return names.slice(0, width).map((written, index) => {
    const name = written || `Column ${letterOf(index)}`;
    let unique = name;
    for (let n = 2; used.has(unique); n++) unique = `${name} (${n})`;
    used.add(unique);
    return unique;
  });
}

/**
 * Finds a column by its name, or gives -1. Spaces around it and capitals do not
 * matter.
 */
export function findColumn(columns: readonly string[], name: string): number {
  const exact = columns.indexOf(name);
  if (exact !== -1) return exact;
  const plain = (text: string) => text.trim().toLowerCase();
  return columns.findIndex((column) => plain(column) === plain(name));
}

/** The same, for a step that cannot go on without the column. */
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

export const textOf = (value: Json | undefined): string =>
  value === null || value === undefined ? "" : String(value);
