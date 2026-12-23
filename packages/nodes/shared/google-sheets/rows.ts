import { matches } from "@z8x/core/compare";
import type { z } from "@z8x/core/node-format";
import type { conditions } from "./settings";
import { columnAt, isBlank, type Table } from "./table";

export type Conditions = z.infer<typeof conditions>;

/**
 * Finds the rows that fit every condition, by their place in `table.rows`. Empty
 * rows never fit.
 */
export function rowsThatFit(
  { columns, rows }: Table,
  wanted: Conditions,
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
      questions.every(({ question, at }) =>
        matches({ ...question, value: cells[at] ?? "" }),
      )
    );
  });
}
