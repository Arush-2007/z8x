import { ask } from "@z8x/core/compare";
import { NodeError, PermanentError, type z } from "@z8x/core/node-format";
import type { conditions } from "./settings";
import { columnAt, FIRST_ROW, isBlank, type Table } from "./table";

export type Conditions = z.infer<typeof conditions>;

/** Finds the rows that fit every condition, by their place in `table.rows`. */
export function rowsThatFit(
  table: Table,
  wanted: Conditions,
  timeZone: string,
): number[] {
  return [...table.rows.keys()].filter(rowTest(table, wanted, timeZone));
}

/**
 * Tells of one row whether it fits every condition. Empty rows never fit. Throws
 * for a date in the row that cannot be read, unless an earlier condition has
 * already left the row out.
 */
export function rowTest(
  { columns, rows }: Table,
  wanted: Conditions,
  timeZone: string,
): (index: number) => boolean {
  const questions = wanted.map((question) => ({
    column: question.column,
    at: columnAt(columns, question.column),
    isTrue: ask(question, timeZone),
  }));
  // “Equals” with nothing to compare with usually comes from a missing field. It
  // must not find every row that lacks a value.
  if (
    wanted.some(
      ({ operator, compareTo }) =>
        operator === "equals" && compareTo.trim() === "",
    )
  ) {
    return () => false;
  }
  return (index) => {
    const cells = rows[index] ?? [];
    return (
      !isBlank(cells) &&
      questions.every(({ column, at, isTrue }) => {
        try {
          return isTrue(cells[at] ?? "");
        } catch (error) {
          if (!(error instanceof NodeError)) throw error;
          throw new PermanentError(
            `Row ${index + FIRST_ROW}, column “${column}”: ${error.message}`,
          );
        }
      })
    );
  };
}
