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
  settings: {
    spreadsheetId,
    sheetId: "0",
    conditions: [{ column: "Name", operator: "equals", compareTo: "Asha" }],
  },
  answer: [
    tab(["Name", "Status"], ["Asha", "New"], ["Ravi", "New"]),
    { status: 200, headers: {}, body: { replies: [{}] } },
  ],
  lookAfter: tab(["Name", "Status"], ["Ravi", "New"]),
  output: { rowNumber: 2, row: { Name: "Asha", Status: "New" } },
  badSettings: { spreadsheetId, sheetId: "0", conditions: [] },
};
