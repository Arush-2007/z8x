const answer = {
  formId: "form-1",
  formTitle: "Test drive",
  responseId: "response-1",
  timestamp: "2027-01-01T09:00:00.000Z",
  respondentEmail: "asha@example.com",
  responses: { Name: "Asha", Cars: ["Swift", "Baleno"] },
};

export default {
  settings: {},
  request: {
    method: "POST",
    headers: { "content-type": "application/json" },
    query: {},
    body: new TextEncoder().encode(JSON.stringify(answer)),
  },
  output: answer,
};
