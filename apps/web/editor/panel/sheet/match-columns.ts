import { findColumn } from "@z8x/core/columns";
import { newRow, type Row } from "../form";
import {
  fieldNamed,
  type PickerSource,
  written,
} from "../picker/picker-sources";

/** What goes into each column of a tab, out of the rows that are saved. */
export interface Matched {
  columns: { name: string; row: Row | null }[];
  /** They name a column that the tab does not have, or no longer. */
  missing: Row[];
}

export const isFilled = ({ value }: Row) => value.trim() !== "";

export function matchColumns(columns: string[], rows: Row[]): Matched {
  const at = rows.map(({ name }) => findColumn(columns, name));
  return {
    columns: columns.map((name, index) => ({
      name,
      row: rows[at.indexOf(index)] ?? null,
    })),
    missing: rows.filter((row, index) => at[index] === -1 && isFilled(row)),
  };
}

/** Writes a value for a column, whether it had one before or not. */
export function withColumn(
  columns: string[],
  rows: Row[],
  name: string,
  value: string,
): Row[] {
  const place = columns.indexOf(name);
  const old = rows.find((row) => findColumn(columns, row.name) === place);
  return old
    ? rows.map((row) =>
        row === old ? { ...row, name, value, saved: undefined } : row,
      )
    : [...rows, newRow(name, value)];
}

/** Gives every column without a value the field with the same name, if any. */
export function matchByName(
  columns: string[],
  rows: Row[],
  sources: PickerSource[],
): Row[] {
  let next = rows;
  for (const { name, row } of matchColumns(columns, rows).columns) {
    if (row && isFilled(row)) continue;
    const field = fieldNamed(sources, name);
    if (field) next = withColumn(columns, next, name, written(field.path));
  }
  return next;
}
