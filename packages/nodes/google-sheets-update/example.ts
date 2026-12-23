const spreadsheetId = "1AbCdEfGhIjKlMnOpQrStUvWxYz0123456789-_AbCdE";

export default {
  settings: {
    spreadsheetId,
    sheetId: "0",
    rowNumber: "2",
    conditions: [{ column: "Name", operator: "equals", compareTo: "Asha" }],
    values: { Status: "Called" },
  },
  answer: [
    {
      status: 200,
      headers: {},
      body: {
        valueRanges: [
          {
            valueRange: {
              range: "Leads!A1:Z1000",
              values: [
                ["Name", "Status"],
                ["Asha", "New"],
              ],
            },
            dataFilters: [{ gridRange: { sheetId: 0 } }],
          },
        ],
      },
    },
    {
      status: 200,
      headers: {},
      body: {
        responses: [
          {
            updatedRange: "Leads!B2",
            updatedData: { values: [["Asha", "Called"]] },
            dataFilter: { gridRange: { sheetId: 0, startRowIndex: 1 } },
          },
        ],
      },
    },
  ],
  output: { rowNumber: 2, row: { Name: "Asha", Status: "Called" } },
  badSettings: {
    spreadsheetId,
    sheetId: "0",
    rowNumber: "2",
    values: { Status: "Called" },
  },
};
