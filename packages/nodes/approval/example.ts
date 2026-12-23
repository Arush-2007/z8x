import type { Question } from "@z8x/core/engine";

const edits: Question = {
  title: "Send this offer?",
  texts: [{ key: "key-1", text: "Dear Asha, it costs ₹450" }],
};

export default {
  settings: { question: "Send this offer?", text: "Dear Asha, it costs ₹500" },
  outcome: "ask",
  resumed: { after: "ask", answer: "approved", edits },
  output: { text: "Dear Asha, it costs ₹450", answer: "approved" },
  badSettings: { text: " " },
};
