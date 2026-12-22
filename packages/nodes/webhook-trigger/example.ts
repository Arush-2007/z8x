export default {
  settings: {},
  badSettings: { checkSignature: "yes" },
  request: {
    method: "POST",
    headers: { "content-type": "application/json" },
    query: { shop: "1" },
    body: new TextEncoder().encode('{"order": 7}'),
  },
  output: {
    body: { order: 7 },
    headers: { "content-type": "application/json" },
    query: { shop: "1" },
  },
};
