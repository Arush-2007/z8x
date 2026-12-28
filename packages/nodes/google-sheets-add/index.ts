import { columnsOf, letterOf } from "@z8x/core/columns";
import {
  defineNode,
  type FailedItem,
  NoAnswerError,
  NodeError,
  PermanentError,
  TemporaryError,
} from "@z8x/core/node-format";
import { connection } from "../shared/google-sheets/connection";
import {
  eachGroup,
  noSuchTab,
  type Tab,
  tablesOf,
  type Written,
} from "../shared/google-sheets/items";
import { cellChange, startOf } from "../shared/google-sheets/places";
import { readTable } from "../shared/google-sheets/read-table";
import {
  GoogleRefusal,
  Spreadsheet,
} from "../shared/google-sheets/spreadsheet";
import { asRecord, type Table, textOf } from "../shared/google-sheets/table";
import { asShown, placeIn } from "./place";
import { type Item, input, type Output, output, rowOf } from "./row";

/** Adds one row for each item. Rows for the same tab go together. */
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
  // Rows for the same tab go in one or two requests, however many they are.
  atOnce: 100,
  run: ({ items, connection, tools }) =>
    eachGroup(
      items,
      ({ spreadsheetId, sheetId }) => `${spreadsheetId}:${sheetId}`,
      (group, tab) => {
        const spreadsheet = new Spreadsheet(
          tab.spreadsheetId,
          tools.http,
          connection,
        );
        const read = () => tablesOf([tab], connection, tools.http);
        const isAtBottom = group.every(
          ({ input }) => input.position === "bottom" && !input.emptyRowAbove,
        );
        return isAtBottom
          ? addTo(spreadsheet, tab, group, read, tools.timeZone)
          : placeIn(spreadsheet, read, tab, group, tools.timeZone);
      },
    ),
});

/** Adds rows below the last one that is filled. */
async function addTo(
  spreadsheet: Spreadsheet,
  tab: Tab,
  items: Item[],
  read: () => Promise<(tab: Tab) => Table>,
  timeZone: string,
): Promise<Written<Output>> {
  const { sheetId } = tab;
  const found = await spreadsheet.tableOf(sheetId);
  if (!found) throw noSuchTab();
  const { tableRows } = found;
  const isNumbered = items.some(({ input }) => input.numbering.length > 0);
  // Otherwise Google finds the bottom by itself, so nobody has to read the tab.
  // No wait comes between this reading and the writing, or another run could take
  // the same number.
  const tables = tableRows !== null || isNumbered ? await read() : null;
  const table = tables?.(tab);
  // Google would put the rows below the empty ones that the table ends with,
  // where nobody looks for them.
  if (tables && table && tableRows && table.rows.length + 1 < tableRows) {
    let isFirst = true;
    const readAgain = async () => {
      if (!isFirst) return read();
      isFirst = false;
      return tables;
    };
    return placeIn(spreadsheet, readAgain, tab, items, timeZone);
  }
  const { title, columns } = table
    ? { title: found.title, columns: table.columns }
    : await readNames(spreadsheet, sheetId);
  const failed: FailedItem[] = [];
  const ready: { item: Item; row: (string | null)[] }[] = [];
  const rows = [...(table?.rows ?? [])];
  for (const item of items) {
    try {
      const row = rowOf(columns, item.input, rows);
      ready.push({ item, row });
      rows.push(row.map(asShown));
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
