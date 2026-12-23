import {
  defineNode,
  type InputItem,
  PermanentError,
  shown,
  z,
} from "@z8x/core/node-format";
import { connection } from "../shared/google-sheets/connection";
import {
  eachGroup,
  eachItem,
  tablesOf,
  type Written,
} from "../shared/google-sheets/items";
import { cellChange } from "../shared/google-sheets/places";
import { rowsThatFit } from "../shared/google-sheets/rows";
import {
  conditions,
  maybeRowFields,
  newValues,
  noRow,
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
            "From an earlier step, such as Find Rows. Leave it empty to find the row by its values only.",
          field: { kind: "text", placeholder: "@<FIND_ROWS_1.rowNumber>@" },
        }),
      ),
    conditions: conditions.default([]).meta(
      shown({
        title: "Conditions",
        description:
          "Finds the row by its values. Together with a row number, they make sure that it is still the right row, because rows move when somebody adds or sorts some.",
        field: { kind: "list", itemName: "condition" },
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
    values: newValues,
  })
  .superRefine(({ rowNumber, conditions, values }, problems) => {
    if (rowNumber === "" && conditions.length === 0) {
      problems.addIssue({
        code: "custom",
        path: ["conditions"],
        message: "Give a row number or add a condition, to say which row",
      });
    }
    // This step may be sent twice. The second time, such a row would no longer
    // fit, and the step would find none or take another one.
    const written = new Set(Object.keys(values).map(plain));
    for (const [index, { column }] of conditions.entries()) {
      if (!written.has(plain(column))) continue;
      problems.addIssue({
        code: "custom",
        path: ["conditions", index, "column"],
        message: `This step changes “${column}”, so it cannot find the row by it. Find the row with Find Rows first, and give its row number here`,
      });
    }
  })
  .describe(
    "Writes new values into one row, and leaves its other columns as they are. Continues by Updated, or by Not found when no row fits.",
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
  input,
  output,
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
          await tablesOf(tabs, connection, tools.http),
          group,
        );
      },
    ),
});

/** One row to write, and where it stands in the table. */
interface Change {
  item: Item;
  table: Table;
  index: number;
  range: GridRange;
  values: (string | null)[];
}

async function update(
  spreadsheet: Spreadsheet,
  tableOf: (input: Input) => Table,
  items: Item[],
): Promise<Written<Output>> {
  const changes: Change[] = [];
  const others = eachItem(items, (item) => {
    const { input } = item;
    const table = tableOf(input);
    // Before looking for the row, so a wrong name is always reported.
    const values = valuesOf(table.columns, input.values);
    const index = rowFor(table, input);
    if (index === null) {
      return [item.output(noRow, { branch: "not-found" })];
    }
    const startRowIndex = index + FIRST_ROW - 1;
    changes.push({
      item,
      table,
      index,
      values,
      range: {
        sheetId: input.sheetId,
        startRowIndex,
        endRowIndex: startRowIndex + 1,
        startColumnIndex: 0,
        endColumnIndex: table.columns.length,
      },
    });
    return [];
  });
  if (changes.length === 0) return { items: others, changed: [] };

  const written = await spreadsheet.write(
    changes.map(({ range, values }) => ({ range, values: [values] })),
  );
  const now = changes.map((change, n) => ({
    ...change,
    // The whole row, so formulas in it have their new value too.
    cells: change.table.columns.map((_, column) =>
      textOf(written[n]?.values[0]?.[column]),
    ),
  }));
  return {
    items: [
      ...others,
      ...now.map(({ item, table, index, cells }) =>
        item.output(
          {
            rowNumber: index + FIRST_ROW,
            row: asRecord(table.columns, cells),
          },
          { branch: "updated" },
        ),
      ),
    ],
    changed: now.flatMap(({ item, table, index, values, cells }) =>
      cells.flatMap((value, column) => {
        const isOurs =
          values[column] !== null || value !== table.rows[index]?.[column];
        return isOurs
          ? cellChange(
              spreadsheet.id,
              item.input.sheetId,
              index + FIRST_ROW,
              column,
              value,
            )
          : [];
      }),
    ),
  };
}

/** The place of the row in the table, or null when there is none. */
function rowFor(
  table: Table,
  { rowNumber, conditions, ifSeveral }: Input,
): number | null {
  if (rowNumber !== "") {
    const index = Number(rowNumber) - FIRST_ROW;
    if (index < 0) {
      throw new PermanentError("Row 1 holds the names of the columns");
    }
    if (index >= table.rows.length) return null;
    const fits =
      conditions.length === 0 || rowsThatFit(table, conditions).includes(index);
    return fits ? index : null;
  }
  const found = rowsThatFit(table, conditions);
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
