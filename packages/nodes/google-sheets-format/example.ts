const spreadsheetId = "1AbCdEfGhIjKlMnOpQrStUvWxYz0123456789-_AbCdE";

export default {
  settings: {
    spreadsheetId,
    sheetId: "0",
    rules: [
      {
        rows: "matching",
        conditions: [
          { column: "Status", operator: "equals", compareTo: "Paid" },
        ],
        background: "#B7E1CD",
      },
    ],
  },
  answer: [
    {
      status: 200,
      headers: {},
      body: {
        sheets: [{ properties: { gridProperties: { rowCount: 1000 } } }],
      },
    },
    {
      status: 200,
      headers: {},
      body: {
        valueRanges: [
          {
            valueRange: { range: "Leads!A1:Z1", values: [["Name", "Status"]] },
            dataFilters: [{ gridRange: { sheetId: 0 } }],
          },
        ],
      },
    },
    { status: 200, headers: {}, body: { replies: [{}] } },
  ],
  output: { rules: 1, result: "changed" },
  badSettings: {
    spreadsheetId,
    sheetId: "0",
    rules: [{ rows: "matching", conditions: [] }],
  },
};
