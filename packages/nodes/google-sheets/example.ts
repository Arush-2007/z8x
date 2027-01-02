const spreadsheetId = "1AbCdEfGhIjKlMnOpQrStUvWxYz0123456789-_AbCdE";

export default {
  settings: {
    action: "add",
    spreadsheetId,
    sheetId: "0",
    values: { Name: "Asha" },
  },
  otherSettings: ["find", "update", "delete", "format", "calculate"].map(
    (action) => ({
      action,
    }),
  ),
  answer: [
    {
      status: 200,
      headers: {},
      body: { sheets: [{ properties: { title: "Leads" } }] },
    },
    {
      status: 200,
      headers: {},
      body: {
        valueRanges: [
          {
            valueRange: {
              range: "Leads!A1:Z1",
              values: [["Name", "Status"]],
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
        updates: {
          updatedRange: "Leads!A7:B7",
          updatedData: { values: [["Asha"]] },
        },
      },
    },
  ],
  output: { rowNumber: 7, row: { Name: "Asha", Status: "" }, result: "added" },
  badSettings: { action: "add", spreadsheetId, sheetId: "0", values: {} },
};
