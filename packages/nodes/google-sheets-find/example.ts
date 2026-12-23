const spreadsheetId = "1AbCdEfGhIjKlMnOpQrStUvWxYz0123456789-_AbCdE";

export default {
  settings: {
    spreadsheetId,
    sheetId: "0",
    conditions: [{ column: "Status", operator: "equals", compareTo: "New" }],
  },
  answer: {
    status: 200,
    headers: {},
    body: {
      valueRanges: [
        {
          valueRange: {
            range: "Leads!A1:Z1000",
            values: [
              ["Name", "Status"],
              ["Ravi", "Called"],
              ["Asha", "New"],
            ],
          },
          dataFilters: [{ gridRange: { sheetId: 0 } }],
        },
      ],
    },
  },
  output: { rowNumber: 3, row: { Name: "Asha", Status: "New" } },
  badSettings: { spreadsheetId, sheetId: "0", conditions: [] },
  fails: {
    settings: {
      spreadsheetId,
      sheetId: "0",
      conditions: [{ column: "City", operator: "is_empty" }],
    },
    kind: "permanent",
  },
};
