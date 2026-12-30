import { columnsOf, letterOf } from "@z8x/core/columns";
import {
  type Connection,
  type FailedItem,
  NoAnswerError,
  NodeError,
  type NodeTools,
  PermanentError,
  TemporaryError,
} from "@z8x/core/node-format";
import {
  eachGroup,
  noNames,
  noSuchTab,
  type Tab,
  tablesOf,
  type Written,
} from "../shared/google-sheets/items";
import { cellChange, startOf } from "../shared/google-sheets/places";
import {
  GoogleRefusal,
  Spreadsheet,
} from "../shared/google-sheets/spreadsheet";
import {
  asRecord,
  isBlank,
  type Table,
  textOf,
} from "../shared/google-sheets/table";
import { addUnlessThere } from "./duplicates";
import { createColumns } from "./new-columns";
import { addedRow, asShown, placeIn } from "./place";
import { newRow } from "./row";
import { type Args, addsAlways, type Item, type Output } from "./settings";

/** Adds a row for each item. Rows for the same tab go together. */
export const addRows = ({ items, connection, tools }: Args) =>
  eachGroup(
    items,
    ({ spreadsheetId, sheetId, headingRow }) =>
      `${spreadsheetId}:${sheetId}:${headingRow}`,
    async (group, tab) => {
      await createColumns(tab, connection, tools);
      const add = (rows: Item[], read?: Table) =>
        rows.every(({ input }) => input.position === "bottom")
          ? addBelow(tab, rows, connection, tools, read)
          : placeIn(tab, rows, connection, tools, read);
      return group.every(({ input }) => addsAlways(input))
        ? add(group)
        : addUnlessThere(tab, group, connection, tools, add);
    },
  );

/** Adds rows below the last one that is filled. */
async function addBelow(
  tab: Tab,
  items: Item[],
  connection: Connection,
  tools: NodeTools,
  /** The tab as it is, if somebody has just read it. */
  read?: Table,
): Promise<Written<Output>> {
  const { spreadsheetId, sheetId, headingRow } = tab;
  const spreadsheet = new Spreadsheet(spreadsheetId, tools.http, connection);
  const found = await spreadsheet.tableOf(sheetId, headingRow);
  if (!found) throw noSuchTab();
  const { lastRow } = found;
  const isNumbered = items.some(({ input }) => input.serialNumbers.length > 0);
  const readAll = async () =>
    (await tablesOf([tab], connection, tools.http))(tab);
  // Otherwise Google finds the bottom by itself, so nobody has to read the tab,
  // which may hold more than a step can read. No wait comes between this reading
  // and the writing, or another run could take the same number.
  let table = read ?? (isNumbered ? await readAll() : null);
  const names = table ? null : await readNames(spreadsheet, tab, lastRow);
  if (names?.endsEmpty) table = await readAll();
  if (
    table &&
    // Google would put the rows below the empty ones that the table ends with,
    // where nobody looks for them.
    (table.rows.length + headingRow < (lastRow ?? 0) ||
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
      const row = newRow(columns, item.input, rows);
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
      headingRow,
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
        return addedRow(item, rowNumber, asRecord(columns, cells));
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
  { sheetId, headingRow }: Tab,
  lastRow: number | null,
) {
  const hasRows = lastRow !== null && lastRow > headingRow;
  const [names, last] = await spreadsheet
    .read([
      { sheetId, startRowIndex: headingRow - 1, endRowIndex: headingRow },
      ...(hasRows
        ? [{ sheetId, startRowIndex: lastRow - 1, endRowIndex: lastRow }]
        : []),
    ])
    .catch((error) => {
      // The tab was there a moment ago, so it has fewer rows than that.
      throw error instanceof GoogleRefusal && error.status === 400
        ? noNames(headingRow)
        : error;
    });
  const title = names && startOf(names.range)?.title;
  if (!title) throw noSuchTab();
  const [written = []] = names.values;
  // Google finds the table by its first column.
  if (textOf(written[0]).trim() === "") {
    throw new PermanentError(
      `Cell A${headingRow} of the tab “${title}” is empty. The heading row must name the columns, beginning in column A`,
    );
  }
  const columns = columnsOf(written);
  const [lastCells = []] = last?.values ?? [];
  const endsEmpty =
    hasRows && isBlank(columns.map((_, index) => textOf(lastCells[index])));
  return { title, columns, endsEmpty };
}
