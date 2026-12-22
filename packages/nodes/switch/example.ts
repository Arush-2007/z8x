const paid = {
  id: "case-1",
  name: "Paid",
  value: "paid",
  operator: "equals",
  compareTo: "paid",
};

export default {
  settings: { cases: [paid] },
  output: { matched: "Paid" },
  badSettings: { cases: [paid, paid] },
};
