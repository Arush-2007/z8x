import { eachItem, tablesOf } from "../shared/google-sheets/items";
import { rowsThatFit } from "../shared/google-sheets/rows";
import {
  asRecord,
  columnAt,
  FIRST_ROW,
  isBlank,
  type Table,
} from "../shared/google-sheets/table";
import { type Args, NOT_FOUND, type Settings } from "./settings";

/** Gives the rows of a tab that match, or every row that is not empty. */
export async function findRows({ items, connection, tools }: Args) {
  const inputs = items.map(({ input }) => input);
  const tableOf = await tablesOf(inputs, connection, tools.http);
  return {
    items: eachItem(items, (item) => {
      const table = tableOf(item.input);
      const { columns, rows } = table;
      const found = rowsFor(table, item.input, tools.timeZone);
      if (found.length === 0) {
        return [item.output(NOT_FOUND, { branch: "not-found" })];
      }
      return found.map((index) =>
        item.output(
          {
            rowNumber: index + FIRST_ROW,
            row: asRecord(columns, rows[index] ?? []),
            result: "found",
          },
          { branch: "found" },
        ),
      );
    }),
  };
}

function rowsFor(
  table: Table,
  { rows, findConditions, take, highestIn }: Settings,
  timeZone: string,
): number[] {
  if (rows === "every") {
    return [...table.rows.keys()].filter(
      (index) => !isBlank(table.rows[index] ?? []),
    );
  }
  const all = rowsThatFit(table, findConditions, timeZone);
  switch (take) {
    case "all":
      return all;
    case "first":
      return all.slice(0, 1);
    case "last":
      return all.slice(-1);
    case "highest":
      return highestOf(table, all, highestIn);
  }
}

/** The row with the highest number in a column, or none when it has no numbers. */
function highestOf(
  { columns, rows }: Table,
  among: number[],
  column: string,
): number[] {
  const at = columnAt(columns, column);
  let highest = Number.NEGATIVE_INFINITY;
  let found: number[] = [];
  for (const index of among) {
    const cell = rows[index]?.[at]?.trim() ?? "";
    const number = cell === "" ? Number.NaN : Number(cell);
    if (!(number > highest)) continue;
    highest = number;
    found = [index];
  }
  return found;
}
