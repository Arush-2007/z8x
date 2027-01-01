import { defineNode, z } from "@z8x/core/node-format";
import { connection } from "../shared/google-sheets/connection";
import { eachItem, tablesOf } from "../shared/google-sheets/items";
import { readTable } from "../shared/google-sheets/read-table";
import { rowFields, tabSettings } from "../shared/google-sheets/settings";
import { asRecord, FIRST_ROW, isBlank } from "../shared/google-sheets/table";

/** Gives every row of a tab, one item for each. */
export default defineNode({
  type: "google-sheets-read",
  version: 1,
  name: "Read Rows",
  description: "Reads every row of a Google Sheets tab",
  icon: "google-sheets.svg",
  connection,
  readTable,
  input: z
    .object(tabSettings)
    .describe(
      "Reads a whole tab, and continues once for each row. The first row of the tab must name the columns. Empty rows are left out.",
    ),
  output: z.object(rowFields),
  dashboard: {
    about: "Sheet",
    lines: [
      {
        label: "Read",
        text: "{items|row|rows} read from {setting.seen.tab}",
      },
      { label: "Read", text: "{items|row|rows} read" },
    ],
    content: {
      kind: "rows",
      field: "row",
      one: "row",
      many: "rows",
      title: "{items|row|rows} read",
    },
    numbers: [{ count: "items", one: "row read", many: "rows read" }],
  },
  sideEffect: "read",
  items: "many",
  async run({ items, connection, tools }) {
    const inputs = items.map(({ input }) => input);
    const tableOf = await tablesOf(inputs, connection, tools.http);
    return {
      items: eachItem(items, (item) => {
        const { columns, rows } = tableOf(item.input);
        return rows.flatMap((cells, index) =>
          isBlank(cells)
            ? []
            : item.output({
                rowNumber: index + FIRST_ROW,
                row: asRecord(columns, cells),
              }),
        );
      }),
    };
  },
});
