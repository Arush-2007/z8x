export default {
  settings: {
    code: "return Number(input.price) * 2;",
    values: { price: "21" },
  },
  output: { result: 42, logs: [] },
  badSettings: { code: " " },
  fails: {
    settings: { code: "throw new Error('no price')" },
    kind: "permanent",
  },
};
