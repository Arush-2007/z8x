import { expect, test } from "vitest";
import { TRIAL } from "../../scripts/sheets-trial-steps";
import { FakeGoogle } from "./fake-google";
import { run, SHEET } from "./setup";

const ORDERS = [
  ["Orders of the year"],
  [],
  ["ORDER NO", "NAME", "PHONE", "STATUS", "AMOUNT", "DISTANCE", "NOTE"],
  ["0001", "Star Fleet", "9000000001", "Urgent", "1250", "120", ""],
  ["0002", "Moon Motors", "9000000002", "Open", "4500.5", "80", ""],
  ["0003", "River Cabs", "9000000003", "Open", "700", "45", ""],
  ["0004", "Hill Tours", "9000000004", "Urgent", "99999", "310", ""],
  ["0005", "Lake Taxis", "9000000005", "Open", "810", "15", "delete me"],
];

test("the steps of the trial do what the owner is told", async () => {
  const google = new FakeGoogle();
  google.put(
    SHEET,
    { sheetId: 1, title: "Orders", rows: structuredClone(ORDERS) },
    {
      sheetId: 2,
      title: "Chips",
      rows: [
        ["TASK", "COST"],
        ["Tyres", "169614"],
      ],
      tableRows: 2,
      tables: [
        {
          tableId: "t",
          range: {
            sheetId: 2,
            startRowIndex: 0,
            endRowIndex: 2,
            startColumnIndex: 0,
            endColumnIndex: 2,
          },
          columnProperties: [
            { columnIndex: 0, columnName: "TASK" },
            { columnIndex: 1, columnName: "COST" },
          ],
        },
      ],
    },
  );
  for (let time = 0; time < 2; time++) {
    for (const { name, tab, settings } of TRIAL) {
      const filled = JSON.parse(
        JSON.stringify(settings).replaceAll("@<duplicate_skip.row.NOTE>@", ""),
      );
      const { failed, data } = await run("google-sheets", google, {
        sheetId: tab === "Orders" ? 1 : 2,
        headingRow: tab === "Orders" ? 3 : 1,
        ...filled,
      });
      expect(
        failed.map(({ error }) => error.message),
        name,
      ).toEqual([]);
      if (name === "SKIP_DUPLICATE") {
        expect(data).toMatchObject([{ row: { NOTE: "" } }]);
      }
    }
  }
  const names = google.tab(SHEET, 1).rows.map(([, name]) => name);
  expect(names.filter((name) => name === "Follow-up")).toHaveLength(4);
  expect(names).not.toContain("MISTAKE");
  expect(names).not.toContain("Lake Taxis");
  expect(google.tab(SHEET, 2).rows[0]).toEqual(["TASK", "COST", "SUPPLIER"]);
});
