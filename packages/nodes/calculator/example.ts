export default {
  settings: { formula: "price * 1.18", values: { price: "₹1,200" } },
  output: { result: 1416, formula: "1200 * 1.18" },
  badSettings: { formula: "1 +* 2" },
  fails: {
    settings: { formula: "1 / price", values: { price: "0" } },
    kind: "permanent",
  },
};
