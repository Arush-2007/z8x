import { columnsOf, letterOf } from "@z8x/core/columns";
import {
  defineNode,
  type FailedItem,
  type InputItem,
  NoAnswerError,
  NodeError,
  PermanentError,
  TemporaryError,
  z,
} from "@z8x/core/node-format";
import { connection } from "../shared/google-sheets/connection";
import {
  eachGroup,
  noSuchTab,
  type Written,
} from "../shared/google-sheets/items";
import { cellChange, startOf } from "../shared/google-sheets/places";
import { readTable } from "../shared/google-sheets/read-table";
import {
  inValues,
  newValues,
  reportMissing,
  rowFields,
  tabSettings,
} from "../shared/google-sheets/settings";
import {
  GoogleRefusal,
  Spreadsheet,
} from "../shared/google-sheets/spreadsheet";
import {
  asRecord,
  columnAt,
  isBlank,
  textOf,
} from "../shared/google-sheets/table";
import { asTyped } from "../shared/google-sheets/typed";

const input = z
  .object({ ...tabSettings, values: newValues })
  .superRefine(({ seen, values }, problems) =>
    reportMissing(seen, inValues(values), problems),
  )
  .describe(
    "Adds a row below the last one. The first row of the tab must name the columns, beginning in column A. A column that you leave out stays empty.",
  );
const output = z.object(rowFields);
type Output = z.infer<typeof output>;
type Item = InputItem<z.infer<typeof input>, Output>;

/** Adds one row for each item. Rows for the same tab go in one request. */
export default defineNode({
  type: "google-sheets-add",
  version: 1,
  name: "Add Row",
  description: "Adds a row to a Google Sheets tab",
  icon: "google-sheets.svg",
  connection,
  readTable,
  input,
  output,
  dashboard: {
    about: "Sheet",
    lines: [
      {
        label: "Added",
        text: "Row {rowNumber} added to {setting.seen.tab}",
      },
      { label: "Added", text: "Row added to {setting.seen.tab}" },
      { label: "Added", text: "Row added" },
    ],
    content: {
      kind: "rows",
      field: "row",
      one: "row",
      many: "rows",
      title: "{items|row|rows} added",
      marked: "all",
    },
    output: { rowNumber: "value" },
    numbers: [
      { count: "done", one: "row added", many: "rows added", isMain: true },
    ],
  },
  sideEffect: "write",
  ifUnsure: "ask",
  run: ({ items, connection, tools }) =>
    eachGroup(
      items,
      ({ spreadsheetId, sheetId }) => `${spreadsheetId}:${sheetId}`,
      (group, { spreadsheetId, sheetId }) =>
        addTo(
          new Spreadsheet(spreadsheetId, tools.http, connection),
          sheetId,
          group,
        ),
    ),
});

async function addTo(
  spreadsheet: Spreadsheet,
  sheetId: number,
  items: Item[],
): Promise<Written<Output>> {
  const { title, columns } = await readNames(spreadsheet, sheetId);
  const failed: FailedItem[] = [];
  const ready: { item: Item; row: (string | null)[] }[] = [];
  for (const item of items) {
    try {
      ready.push({ item, row: rowOf(columns, item.input.values) });
    } catch (error) {
      if (!(error instanceof NodeError)) throw error;
      failed.push(item.fail(error));
    }
  }
  if (ready.length === 0) return { items: failed, changed: [] };

  const written = await spreadsheet
    .append(
      title,
      ready.map(({ row }) => row),
    )
    .catch((error) => {
      throw error instanceof GoogleRefusal &&
        error.message.includes("Unable to parse range")
        ? new TemporaryError("Somebody renamed the tab at this moment")
        : error;
    });
  const start = startOf(written.range);
  if (!start) throw new NoAnswerError("Google did not say where the rows are");

  return {
    items: [
      ...failed,
      ...ready.map(({ item }, index) => {
        const rowNumber = start.row + index;
        // The rows are there, so only a person can put this right.
        if (start.column !== 0) {
          return item.fail(
            new PermanentError(
              `Google put the row at ${letterOf(start.column)}${rowNumber} and not in column A, because it found another table there. Move the row, and keep the table apart from others on this tab`,
            ),
          );
        }
        const cells = (written.values[index] ?? []).map(textOf);
        return item.output({ rowNumber, row: asRecord(columns, cells) });
      }),
    ],
    changed: written.values.flatMap((cells, index) =>
      cells
        .map(textOf)
        .flatMap((value, column) =>
          value === ""
            ? []
            : cellChange(
                spreadsheet.id,
                sheetId,
                start.row + index,
                start.column + column,
                value,
              ),
        ),
    ),
  };
}

/** The names of the columns, and the name that the tab has at this moment. */
async function readNames(spreadsheet: Spreadsheet, sheetId: number) {
  const [names] = await spreadsheet
    .read([{ sheetId, startRowIndex: 0, endRowIndex: 1 }])
    .catch((error) => {
      throw error instanceof GoogleRefusal && error.status === 400
        ? noSuchTab()
        : error;
    });
  const title = names && startOf(names.range)?.title;
  if (!title) throw noSuchTab();
  const [firstRow = []] = names.values;
  // Google finds the table by its first column.
  if (textOf(firstRow[0]).trim() === "") {
    throw new PermanentError(
      `Cell A1 of the tab “${title}” is empty. The first row must name the columns, beginning in column A`,
    );
  }
  return { title, columns: columnsOf(firstRow) };
}

/** Null for a column that the step does not name. */
function rowOf(
  columns: string[],
  values: Record<string, string>,
): (string | null)[] {
  const row: (string | null)[] = columns.map(() => null);
  for (const [name, value] of Object.entries(values)) {
    if (name.trim() === "") continue;
    row[columnAt(columns, name)] = asTyped(value);
  }
  // An empty row cannot be found again, and the next one would take its place.
  if (isBlank(row.map((cell) => cell?.trim() ?? ""))) {
    throw new PermanentError("Every value is empty, so there is no row to add");
  }
  return row;
}
