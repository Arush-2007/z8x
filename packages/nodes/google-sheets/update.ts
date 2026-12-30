import { NodeError, PermanentError } from "@z8x/core/node-format";
import {
  eachGroup,
  eachItem,
  type Tab,
  tablesOf,
  type Written,
} from "../shared/google-sheets/items";
import { cellChange } from "../shared/google-sheets/places";
import {
  type Conditions,
  rowsThatFit,
  rowTest,
} from "../shared/google-sheets/rows";
import {
  type GridRange,
  Spreadsheet,
} from "../shared/google-sheets/spreadsheet";
import { asRecord, type Table, textOf } from "../shared/google-sheets/table";
import { valuesOf } from "./row";
import {
  type Args,
  type Item,
  NOT_FOUND,
  type Output,
  type Settings,
} from "./settings";

/** Changes the rows that match. Those of a spreadsheet go in one request. */
export const updateRows = ({ items, connection, tools }: Args) =>
  eachGroup(
    items,
    ({ spreadsheetId }) => spreadsheetId,
    async (group, { spreadsheetId }) => {
      const tabs = group.map(({ input }) => input);
      return update(
        new Spreadsheet(spreadsheetId, tools.http, connection),
        () => tablesOf(tabs, connection, tools.http),
        group,
        tools.timeZone,
      );
    },
  );

/** One row to write, where it stands in the table, and the items that change it. */
interface Change {
  items: Item[];
  sheetId: number;
  table: Table;
  index: number;
  values: (string | null)[];
}

const rangeOf = ({
  sheetId,
  index,
  table,
}: Omit<Change, "values">): GridRange => ({
  sheetId,
  startRowIndex: index + table.firstRow - 1,
  endRowIndex: index + table.firstRow,
  startColumnIndex: 0,
  endColumnIndex: table.columns.length,
});

export async function update(
  spreadsheet: Spreadsheet,
  read: () => Promise<(tab: Tab) => Table>,
  items: Item[],
  timeZone: string,
): Promise<Written<Output>> {
  const tableOf = await read();
  const changes = new Map<string, Change>();
  const others = eachItem(items, (item) => {
    const { input } = item;
    const table = tableOf(input);
    // Before looking for the row, so a wrong name is always reported.
    const values = valuesOf(table.columns, input.values).map((value) =>
      // An empty answer never erases what is there.
      value?.trim() === "" ? null : value,
    );
    const found = rowsFor(table, input, timeZone);
    if (found.length === 0) {
      return [item.output(NOT_FOUND, { branch: "not-found" })];
    }
    // Items that change the same row are one change, or none of them would know
    // what the row holds in the end. In a column of both, the last one stays.
    for (const index of found) {
      const row = `${input.sheetId}:${index}`;
      const other = changes.get(row);
      changes.set(row, {
        items: [...(other?.items ?? []), item],
        sheetId: input.sheetId,
        table,
        index,
        values: values.map(
          (value, column) => value ?? other?.values[column] ?? null,
        ),
      });
    }
    return [];
  });
  if (changes.size === 0) return { items: others, changed: [] };

  const written = await spreadsheet.write(
    [...changes.values()].map(({ values, ...change }) => ({
      range: rangeOf(change),
      values: [values],
    })),
  );
  const now = [...changes.values()].map((change, n) => ({
    ...change,
    // The whole row, so formulas in it have their new value too.
    cells: change.table.columns.map((_, column) =>
      textOf(written[n]?.values[0]?.[column]),
    ),
  }));
  const moved = await movedMeanwhile(spreadsheet.id, now, read, timeZone);
  return {
    items: [
      ...others,
      ...now.flatMap(({ items, table, index, cells }, n) =>
        items.map((item) => {
          if (moved.has(n)) {
            return item.fail(
              new PermanentError(
                `Rows seem to have moved at the moment this step wrote, so it may have changed row ${index + table.firstRow} of somebody else. Check that row, and run the step again`,
              ),
            );
          }
          return item.output(
            {
              rowNumber: index + table.firstRow,
              row: asRecord(table.columns, cells),
              result: "updated",
            },
            { branch: "updated" },
          );
        }),
      ),
    ],
    changed: now.flatMap(({ sheetId, table, index, values, cells }, n) =>
      cells.flatMap((value, column) => {
        // Another cell that changed holds a formula, unless it is another row.
        const isOurs =
          values[column] !== null ||
          (!moved.has(n) && value !== table.rows[index]?.[column]);
        return isOurs
          ? cellChange(
              spreadsheet.id,
              sheetId,
              index + table.firstRow,
              column,
              value,
            )
          : [];
      }),
    ),
  };
}

/**
 * Finds the changes that may have landed in the wrong row, by their place in the
 * list. Google writes to a place and not to a row, so rows can move between the
 * reading and the writing. The answer then does not fit the conditions. A formula
 * can cause that as well, and it needs another look to see which one it is.
 */
async function movedMeanwhile(
  spreadsheetId: string,
  written: (Change & { cells: string[] })[],
  read: () => Promise<(input: Tab) => Table>,
  timeZone: string,
): Promise<Set<number>> {
  const fits = (table: Table, wanted: Conditions) => {
    try {
      return rowTest(table, wanted, timeZone)(0);
    } catch (error) {
      // A date that cannot be read: it may be another row, and ours is written.
      if (error instanceof NodeError) return false;
      throw error;
    }
  };
  const suspects = [...written.entries()].filter(
    ([, { items, table, cells }]) =>
      !items.every(({ input }) =>
        fits({ ...table, rows: [cells] }, input.updateConditions),
      ),
  );
  if (suspects.length === 0) return new Set();
  const tableOf = await read();

  const hasMoved = ({
    sheetId,
    table,
    index,
    values,
    cells,
  }: Change & { cells: string[] }) => {
    const others = values.flatMap((value, column) =>
      value === null ? [column] : [],
    );
    const isSame = (a: string[], b: string[]) =>
      others.every((column) => a[column] === b[column]);
    const ours = table.rows[index] ?? [];
    // It is a row that stood elsewhere, or an empty one: ours was deleted.
    if (others.every((column) => cells[column] === "")) return true;
    if (table.rows.some((row, at) => at !== index && isSame(row, cells))) {
      return true;
    }
    try {
      return tableOf({
        spreadsheetId,
        sheetId,
        headingRow: table.firstRow - 1,
      }).rows.some((row) => isSame(row, ours));
    } catch (error) {
      // Nobody knows, and the value is written. So a person has to look.
      if (error instanceof NodeError) return true;
      throw error;
    }
  };
  return new Set(
    suspects.flatMap(([n, change]) => (hasMoved(change) ? [n] : [])),
  );
}

/** The places of the rows in the table. */
function rowsFor(
  table: Table,
  { updateConditions, ifSeveralToUpdate }: Settings,
  timeZone: string,
): number[] {
  const found = rowsThatFit(table, updateConditions, timeZone);
  if (found.length > 1 && ifSeveralToUpdate === "stop") {
    const numbers = found.slice(0, 5).map((index) => index + table.firstRow);
    throw new PermanentError(
      `${found.length} rows match, such as ${numbers.join(", ")}, so nothing was changed. Add a condition, or choose First or All`,
    );
  }
  return ifSeveralToUpdate === "all" ? found : found.slice(0, 1);
}
