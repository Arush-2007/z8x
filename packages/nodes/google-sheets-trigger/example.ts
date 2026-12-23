const spreadsheetId = "1AbCdEfGhIjKlMnOpQrStUvWxYz0123456789-_AbCdE";

const tab = (...rows: string[][]) => ({
  status: 200,
  headers: {},
  body: {
    valueRanges: [
      {
        valueRange: { range: "Leads!A1:Z1000", values: rows },
        dataFilters: [{ gridRange: { sheetId: 0 } }],
      },
    ],
  },
});

export default {
  settings: { spreadsheetId, sheetId: "0" },
  looks: {
    first: tab(["Name", "Status"], ["Asha", "New"]),
    later: tab(["Name", "Status"], ["Asha", "Called"]),
  },
  output: {
    rowNumber: 2,
    row: { Name: "Asha", Status: "Called" },
    change: "changed",
    changedColumns: ["Status"],
  },
  badSettings: { spreadsheetId, sheetId: "0", on: "deleted" },
};
