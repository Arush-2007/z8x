import { findColumn } from "@z8x/core/columns";
import { newRow, type Row } from "../form";
import {
  isSameName,
  type PickerField,
  type PickerSource,
  singleFields,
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

/**
 * Writes a value for a column, whether it had one before or not. A column without
 * a value has no row.
 */
export function withColumn(
  columns: string[],
  rows: Row[],
  name: string,
  value: string,
): Row[] {
  const place = columns.indexOf(name);
  const old = rows.find((row) => findColumn(columns, row.name) === place);
  if (value === "") return rows.filter((row) => row !== old);
  return old
    ? rows.map((row) =>
        row === old ? { ...row, name, value, saved: undefined } : row,
      )
    : [...rows, newRow(name, value)];
}

export interface Automatic {
  /** Columns without a value, each with the field of the same name. */
  matches: { column: string; field: PickerField }[];
  /** Fields for which there is no column, each name once. */
  unmatched: PickerField[];
}

/** @param taken columns that get their value in another way, such as a number */
export function matchByName(
  columns: string[],
  rows: Row[],
  taken: string[],
  source: PickerSource,
): Automatic {
  const fields = singleFields(source);
  return {
    matches: matchColumns(columns, rows).columns.flatMap(({ name, row }) => {
      if ((row && isFilled(row)) || findColumn(taken, name) !== -1) return [];
      const field = fields.find(({ label }) => isSameName(label, name));
      return field ? [{ column: name, field }] : [];
    }),
    unmatched: fields.filter(
      ({ label }, index) =>
        label.trim() !== "" &&
        !columns.some((name) => isSameName(name, label)) &&
        fields.findIndex((other) => isSameName(other.label, label)) === index,
    ),
  };
}

/** Writes each field into its column. */
export const withFields = (
  columns: string[],
  rows: Row[],
  matches: Automatic["matches"],
): Row[] =>
  matches.reduce(
    (next, { column, field }) =>
      withColumn(columns, next, column, written(field.path)),
    rows,
  );
