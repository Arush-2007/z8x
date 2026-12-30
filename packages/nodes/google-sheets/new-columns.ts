import { columnsOf, findColumn } from "@z8x/core/columns";
import {
  type Connection,
  NoAnswerError,
  type NodeTools,
  TemporaryError,
} from "@z8x/core/node-format";
import { noSuchTab, tablesOf } from "../shared/google-sheets/items";
import { Spreadsheet } from "../shared/google-sheets/spreadsheet";
import type { Settings } from "./settings";

/**
 * Writes the names of the new columns at the end of the heading row, unless they
 * are there. It happens when the step runs and not in the panel, because only the
 * worker changes a customer's sheet.
 */
export async function createColumns(
  tab: Settings,
  connection: Connection,
  { http }: NodeTools,
): Promise<void> {
  if (tab.newColumns.length === 0) return;
  const { spreadsheetId, sheetId, headingRow } = tab;
  const spreadsheet = new Spreadsheet(spreadsheetId, http, connection);
  const sheets = await spreadsheet.look<{
    properties?: {
      sheetId?: number;
      gridProperties?: { rowCount?: number; columnCount?: number };
    };
  }>("sheets.properties(sheetId,gridProperties(rowCount,columnCount))");
  const found = sheets.find(
    ({ properties }) => (properties?.sheetId ?? 0) === sheetId,
  );
  if (!found) throw noSuchTab();
  const { rowCount = 0, columnCount = 0 } =
    found.properties?.gridProperties ?? {};
  let columns: string[] = [];
  if (headingRow <= rowCount) {
    const [names] = await spreadsheet.read([
      { sheetId, startRowIndex: headingRow - 1, endRowIndex: headingRow },
    ]);
    columns = columnsOf(names?.values[0] ?? []);
  }
  // Throws when only this row is empty, so that no names land among the data.
  if (columns.length === 0) {
    (await tablesOf([tab], connection, http))(tab);
  }

  const missing: string[] = [];
  for (const name of tab.newColumns) {
    if (findColumn([...columns, ...missing], name) === -1) missing.push(name);
  }
  if (missing.length === 0) return;
  const lacks = {
    ROWS: headingRow - rowCount,
    COLUMNS: columns.length + missing.length - columnCount,
  };
  await spreadsheet
    .change([
      ...Object.entries(lacks).flatMap(([dimension, length]) =>
        length > 0 ? [{ appendDimension: { sheetId, dimension, length } }] : [],
      ),
      {
        updateCells: {
          start: {
            sheetId,
            rowIndex: headingRow - 1,
            columnIndex: columns.length,
          },
          rows: [
            {
              // A text as it is, so that no name becomes a formula.
              values: missing.map((stringValue) => ({
                userEnteredValue: { stringValue },
              })),
            },
          ],
          fields: "userEnteredValue",
        },
      },
    ])
    .catch((error) => {
      // The next try sees whether they are there, so it cannot write them twice.
      throw error instanceof NoAnswerError
        ? new TemporaryError(error.message)
        : error;
    });
}
