export default {
  settings: {
    values: [
      { name: "NAME", text: "Ravi kumar", letters: "upper" },
      { name: "TOTAL AMOUNT", text: "₹ 1,69,614.00", keep: "number" },
    ],
  },
  output: { values: { NAME: "RAVI KUMAR", "TOTAL AMOUNT": "169614" } },
  badSettings: { values: [{ name: "", text: "a" }] },
};
