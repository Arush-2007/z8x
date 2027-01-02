import { PermanentError } from "@z8x/core/node-format";
import { eachItem, tablesOf } from "../shared/google-sheets/items";
import { rowsThatFit } from "../shared/google-sheets/rows";
import { columnAt, type Table, textOf } from "../shared/google-sheets/table";
import {
  type Args,
  type Calculation,
  NOT_FOUND,
  NUMBER_OF_ROWS,
  resultName,
  type Settings,
} from "./settings";

/** Calculates with the rows that match: once, or for each value of a column. */
export async function calculate({ items, connection, tools }: Args) {
  const inputs = items.map(({ input }) => input);
  const tableOf = await tablesOf(inputs, connection, tools.http);
  return {
    items: eachItem(items, (item) => {
      const results = resultsOf(
        tableOf(item.input),
        item.input,
        tools.timeZone,
      );
      if (results.length === 0) {
        return [item.output(NOT_FOUND, { branch: "not-found" })];
      }
      return results.map((row) =>
        item.output(
          { rowNumber: null, row, result: "calculated" },
          { branch: "calculated" },
        ),
      );
    }),
  };
}

function resultsOf(
  table: Table,
  { onlyConditions, calculations, eachOf }: Settings,
  timeZone: string,
): Record<string, string>[] {
  const { columns, rows } = table;
  const wanted = calculations.map((calculation) => ({
    ...calculation,
    at: columnAt(columns, calculation.column),
  }));
  const groupAt = eachOf === "" ? null : columnAt(columns, eachOf);
  const found = rowsThatFit(table, onlyConditions, timeZone);
  // As “Equals” compares them, so a condition finds the same rows as a group has.
  const groups = Map.groupBy(found, (index) =>
    groupAt === null ? "" : (rows[index]?.[groupAt] ?? ""),
  );
  return [...groups]
    .filter(([value]) => groupAt === null || value.trim() !== "")
    .map(([value, group]) => ({
      ...(groupAt !== null && { [eachOf]: value }),
      ...Object.fromEntries(
        wanted.map((one) => [resultName(one), resultOf(table, group, one)]),
      ),
      [NUMBER_OF_ROWS]: String(group.length),
    }));
}

/** Empty when there is nothing to calculate with. */
function resultOf(
  { rows, firstRow }: Table,
  group: number[],
  { how, column, at }: Calculation & { at: number },
): string {
  const filled = group.flatMap((index) => {
    const cell = rows[index]?.[at]?.trim() ?? "";
    return cell === "" ? [] : [{ cell, rowNumber: index + firstRow }];
  });
  if (how === "count") return String(filled.length);
  const numbers = filled.map(({ cell, rowNumber }) => {
    if (NUMBER.test(cell) && Number.isFinite(Number(cell))) return Number(cell);
    throw new PermanentError(
      `Row ${rowNumber}, column “${column}”: “${cell.slice(0, 100)}” is not a number. Change it in the sheet, or leave such rows out with a condition`,
    );
  });
  if (how === "total") return textOf(sumOf(numbers));
  const [first] = numbers;
  if (first === undefined) return "";
  switch (how) {
    case "average":
      return textOf(sumOf(numbers) / numbers.length);
    case "smallest":
      return textOf(numbers.reduce((a, b) => Math.min(a, b), first));
    case "largest":
      return textOf(numbers.reduce((a, b) => Math.max(a, b), first));
  }
}

/** As `textOf` writes a number. `Number` alone also reads `0x10`. */
const NUMBER = /^[-+]?(\d+\.?\d*|\.\d+)(e[-+]?\d+)?$/i;

/**
 * Keeps what each addition rounds away, as Neumaier describes. Otherwise a long
 * column of amounts with paise would end in a wrong digit.
 */
function sumOf(numbers: number[]): number {
  let sum = 0;
  let lost = 0;
  for (const number of numbers) {
    const next = sum + number;
    lost +=
      Math.abs(sum) >= Math.abs(number)
        ? sum - next + number
        : number - next + sum;
    sum = next;
  }
  return sum + lost;
}
