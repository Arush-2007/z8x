export default {
  settings: {
    method: "POST",
    url: "https://example.com/orders",
    body: { customer: "Asha" },
  },
  answer: { status: 201, headers: {}, body: { id: 7 } },
  output: { status: 201, headers: {}, body: { id: 7 } },
  badSettings: { method: "POST", url: "example.com" },
};
