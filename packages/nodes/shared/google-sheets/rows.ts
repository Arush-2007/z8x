import { matches } from "@z8x/core/compare";
import { NodeError, PermanentError, type z } from "@z8x/core/node-format";
import type { conditions } from "./settings";
import { columnAt, FIRST_ROW, isBlank, type Table } from "./table";

export type Conditions = z.infer<typeof conditions>;

/**
 * Finds the rows that fit every condition, by their place in `table.rows`. Empty
 * rows never fit. Throws for a date in a row that cannot be read, unless an earlier
 * condition has already left the row out.
 */
export function rowsThatFit(
  { columns, rows }: Table,
  wanted: Conditions,
  timeZone: string,
): number[] {
  const questions = wanted.map((question) => ({
    question,
    at: columnAt(columns, question.column),
  }));
  // “Equals” with nothing to compare with usually comes from a missing field. It
  // must not find every row that lacks a value.
  if (
    questions.some(
      ({ question }) =>
        question.operator === "equals" && question.compareTo.trim() === "",
    )
  ) {
    return [];
  }
  return [...rows.keys()].filter((index) => {
    const cells = rows[index] ?? [];
    return (
      !isBlank(cells) &&
      questions.every(({ question, at }) => {
        try {
          return matches({ ...question, value: cells[at] ?? "" }, timeZone);
        } catch (error) {
          if (!(error instanceof NodeError)) throw error;
          throw new PermanentError(
            `Row ${index + FIRST_ROW}, column “${question.column}”: ${error.message}`,
          );
        }
      })
    );
  });
}
