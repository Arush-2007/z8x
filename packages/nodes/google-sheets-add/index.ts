import { columnsOf, letterOf } from "@z8x/core/columns";
import {
  type Connection,
  defineNode,
  type FailedItem,
  NoAnswerError,
  NodeError,
  type NodeTools,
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
import { asRecord, isBlank, textOf } from "../shared/google-sheets/table";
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
      (group, tab) =>
        group.every(
          ({ input }) => input.position === "bottom" && !input.emptyRowAbove,
        )
          ? addTo(tab, group, connection, tools)
          : placeIn(tab, group, connection, tools),
    ),
});

/** Adds rows below the last one that is filled. */
async function addTo(
  tab: Tab,
  items: Item[],
  connection: Connection,
  tools: NodeTools,
): Promise<Written<Output>> {
  const { spreadsheetId, sheetId } = tab;
  const spreadsheet = new Spreadsheet(spreadsheetId, tools.http, connection);
  const found = await spreadsheet.tableOf(sheetId);
  if (!found) throw noSuchTab();
  const { tableRows } = found;
  const isNumbered = items.some(({ input }) => input.numbering.length > 0);
  const readAll = async () =>
    (await tablesOf([tab], connection, tools.http))(tab);
  // Otherwise Google finds the bottom by itself, so nobody has to read the tab,
  // which may hold more than a step can read. No wait comes between this reading
  // and the writing, or another run could take the same number.
  let table = isNumbered ? await readAll() : null;
  const names = table ? null : await readNames(spreadsheet, sheetId, tableRows);
  if (names?.endsEmpty) table = await readAll();
  if (
    table &&
    // Google would put the rows below the empty ones that the table ends with,
    // where nobody looks for them.
    (table.rows.length + 1 < (tableRows ?? 0) ||
      // It looks for the bottom in the first column, which may hold nothing when it
      // has no name. For a column that is really called so, both ways are right.
      table.columns[0] === `Column ${letterOf(0)}`)
  ) {
    return placeIn(tab, items, connection, tools, table);
  }
  const title = names?.title ?? found.title;
  const columns = table?.columns ?? names?.columns ?? [];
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

/**
 * The names of the columns, the name that the tab has at this moment, and whether
 * its table ends with an empty row.
 */
async function readNames(
  spreadsheet: Spreadsheet,
  sheetId: number,
  tableRows: number | null,
) {
  const hasRows = tableRows !== null && tableRows > 1;
  const [names, last] = await spreadsheet
    .read([
      { sheetId, startRowIndex: 0, endRowIndex: 1 },
      ...(hasRows
        ? [{ sheetId, startRowIndex: tableRows - 1, endRowIndex: tableRows }]
        : []),
    ])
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
  const columns = columnsOf(firstRow);
  const [lastRow = []] = last?.values ?? [];
  const endsEmpty =
    hasRows && isBlank(columns.map((_, index) => textOf(lastRow[index])));
  return { title, columns, endsEmpty };
}
