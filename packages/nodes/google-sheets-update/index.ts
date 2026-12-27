import {
  defineNode,
  type InputItem,
  NodeError,
  PermanentError,
  shown,
  z,
} from "@z8x/core/node-format";
import { connection } from "../shared/google-sheets/connection";
import {
  eachGroup,
  eachItem,
  type Tab,
  tablesOf,
  type Written,
} from "../shared/google-sheets/items";
import { cellChange } from "../shared/google-sheets/places";
import { readTable } from "../shared/google-sheets/read-table";
import {
  type Conditions,
  rowsThatFit,
  rowTest,
} from "../shared/google-sheets/rows";
import {
  conditions,
  inConditions,
  inValues,
  maybeRowFields,
  newValues,
  noRow,
  reportMissing,
  tabSettings,
} from "../shared/google-sheets/settings";
import {
  type GridRange,
  Spreadsheet,
} from "../shared/google-sheets/spreadsheet";
import {
  asRecord,
  columnAt,
  FIRST_ROW,
  type Table,
  textOf,
} from "../shared/google-sheets/table";
import { asTyped } from "../shared/google-sheets/typed";

const input = z
  .object({
    ...tabSettings,
    rowNumber: z.coerce
      .string()
      .trim()
      .regex(/^\d*$/, "The row number must be a whole number")
      .default("")
      .meta(
        shown({
          title: "Row number",
          description:
            "From an earlier step, such as Find Rows. Leave it empty to find the row by the conditions only.",
          field: { kind: "text", placeholder: "@<FIND_ROWS_1.rowNumber>@" },
        }),
      ),
    conditions: conditions.min(1, "Add a condition that says which row").meta(
      shown({
        title: "Match the row where…",
        description:
          "Such as “Phone equals” the number from an earlier step. A row number needs one too: rows move when somebody adds or sorts some, and the number then belongs to another row.",
        field: { kind: "row-match" },
      }),
    ),
    ifSeveral: z
      .enum(["fail", "first"], "Choose what to do when several rows fit")
      .default("fail")
      .meta(
        shown({
          title: "When several rows fit",
          field: {
            kind: "choice",
            names: { fail: "Fail", first: "Update the first one" },
          },
        }),
      ),
    values: newValues.meta(
      shown({
        title: "Columns to write",
        description:
          "A column without a value keeps what it holds. Google reads a value as if somebody typed it, so 500 is a number. A formula is written as plain text.",
        field: { kind: "sheet-columns" },
      }),
    ),
  })
  .superRefine(({ seen, conditions, values }, problems) => {
    const named = [...inConditions(conditions), ...inValues(values)];
    reportMissing(seen, named, problems);
    // This step may be sent twice. The second time, such a row would no longer
    // fit, and the step would find none or take another one.
    const written = new Set(Object.keys(values).map(plain));
    for (const [index, { column }] of conditions.entries()) {
      if (!written.has(plain(column))) continue;
      problems.addIssue({
        code: "custom",
        path: ["conditions", index, "column"],
        message: `This step changes “${column}”, so it cannot find the row by it. Use a column that stays as it is, such as a phone number. To choose rows by “${column}”, put Find Rows before this step, and use the row number and such a column from there`,
      });
    }
  })
  .describe(
    "Writes new values into one row, and leaves its other columns as they are. Continues by Updated, or by Not found when no row fits. The first row of the tab must name the columns.",
  );
const output = z.object(maybeRowFields);
type Input = z.infer<typeof input>;
type Output = z.infer<typeof output>;
type Item = InputItem<Input, Output>;

const plain = (name: string) => name.trim().toLowerCase();

/** Changes one row for each item. Rows of the same spreadsheet go in one request. */
export default defineNode({
  type: "google-sheets-update",
  version: 1,
  name: "Update Row",
  description: "Changes a row of a Google Sheets tab",
  icon: "google-sheets.svg",
  connection,
  readTable,
  input,
  output,
  dashboard: {
    about: "Sheet",
    lines: [
      {
        label: "Not found",
        text: "No matching row in {setting.seen.tab}",
        when: { branch: "not-found" },
        isQuiet: true,
      },
      {
        label: "Not found",
        text: "No matching row",
        when: { branch: "not-found" },
        isQuiet: true,
      },
      {
        label: "Updated",
        text: "Row {rowNumber} updated in {setting.seen.tab}",
      },
      { label: "Updated", text: "Row updated" },
    ],
    content: {
      kind: "rows",
      field: "row",
      one: "row",
      many: "rows",
      title: "{items|row|rows} updated",
      marked: { setting: "values" },
      when: { branch: "updated" },
    },
    output: { rowNumber: "value" },
    numbers: [
      {
        count: "done",
        one: "row updated",
        many: "rows updated",
        short: "updated",
        isMain: true,
        when: { branch: "updated" },
      },
      {
        count: "done",
        one: "row not found",
        many: "rows not found",
        short: "not found",
        when: { branch: "not-found" },
      },
    ],
  },
  sideEffect: "write",
  // Writing the same values into the same row twice changes nothing.
  ifUnsure: "resend",
  // The whole tab is read once for each group.
  atOnce: 100,
  branches: ["updated", "not-found"],
  branchNames: () => ({ updated: "Updated", "not-found": "Not found" }),
  run: ({ items, connection, tools }) =>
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
    ),
});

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
  startRowIndex: index + FIRST_ROW - 1,
  endRowIndex: index + FIRST_ROW,
  startColumnIndex: 0,
  endColumnIndex: table.columns.length,
});

async function update(
  spreadsheet: Spreadsheet,
  read: () => Promise<(input: Tab) => Table>,
  items: Item[],
  timeZone: string,
): Promise<Written<Output>> {
  const tableOf = await read();
  const changes = new Map<string, Change>();
  const others = eachItem(items, (item) => {
    const { input } = item;
    const table = tableOf(input);
    // Before looking for the row, so a wrong name is always reported.
    const values = valuesOf(table.columns, input.values);
    const index = rowFor(table, input, timeZone);
    if (index === null) {
      return [item.output(noRow, { branch: "not-found" })];
    }
    // Items that change the same row are one change, or none of them would know
    // what the row holds in the end. In a column of both, the last one stays.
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
                `Rows seem to have moved at the moment this step wrote, so it may have changed row ${index + FIRST_ROW} of somebody else. Check that row, and run the step again`,
              ),
            );
          }
          return item.output(
            {
              rowNumber: index + FIRST_ROW,
              row: asRecord(table.columns, cells),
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
              index + FIRST_ROW,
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
        fits({ ...table, rows: [cells] }, input.conditions),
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
      return tableOf({ spreadsheetId, sheetId }).rows.some((row) =>
        isSame(row, ours),
      );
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

/** The place of the row in the table, or null when there is none. */
function rowFor(
  table: Table,
  { rowNumber, conditions, ifSeveral }: Input,
  timeZone: string,
): number | null {
  if (rowNumber !== "") {
    const index = Number(rowNumber) - FIRST_ROW;
    if (index < 0) {
      throw new PermanentError("Row 1 holds the names of the columns");
    }
    if (index >= table.rows.length) return null;
    // Only this row: a wrong date in another one does not matter.
    return rowTest(table, conditions, timeZone)(index) ? index : null;
  }
  const found = rowsThatFit(table, conditions, timeZone);
  if (found.length > 1 && ifSeveral === "fail") {
    const numbers = found.slice(0, 5).map((index) => index + FIRST_ROW);
    throw new PermanentError(
      `${found.length} rows fit, such as ${numbers.join(", ")}. Add a condition, or choose to update the first one`,
    );
  }
  return found[0] ?? null;
}

/** Null for a column that stays as it is. */
function valuesOf(
  columns: string[],
  values: Record<string, string>,
): (string | null)[] {
  const row: (string | null)[] = columns.map(() => null);
  for (const [name, value] of Object.entries(values)) {
    if (name.trim() !== "") row[columnAt(columns, name)] = asTyped(value);
  }
  return row;
}
