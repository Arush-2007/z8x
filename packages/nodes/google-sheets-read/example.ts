const spreadsheetId = "1AbCdEfGhIjKlMnOpQrStUvWxYz0123456789-_AbCdE";

export default {
  settings: { spreadsheetId, sheetId: "0" },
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
              ["Asha", "New"],
            ],
          },
          dataFilters: [{ gridRange: { sheetId: 0 } }],
        },
      ],
    },
  },
  output: { rowNumber: 2, row: { Name: "Asha", Status: "New" } },
  badSettings: { spreadsheetId: "my sheet", sheetId: "Leads" },
};
