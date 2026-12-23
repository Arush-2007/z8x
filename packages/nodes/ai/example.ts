export default {
  settings: { prompt: "Is “My order never came” a complaint? Say Yes or No" },
  secrets: { kind: "anthropic", key: "made-up" },
  answer: {
    status: 200,
    headers: {},
    body: {
      stop_reason: "end_turn",
      content: [{ type: "text", text: "Yes\n" }],
    },
  },
  output: { text: "Yes", model: "claude-haiku-5-5" },
  badSettings: { prompt: " " },
};
