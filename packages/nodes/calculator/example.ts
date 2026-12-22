export default {
  settings: { formula: "price * 1.18", values: { price: "₹1,200" } },
  output: { result: 1416, formula: "1200 * 1.18" },
  badSettings: { formula: "" },
  fails: { settings: { formula: "1 / 0" }, kind: "permanent" },
};
