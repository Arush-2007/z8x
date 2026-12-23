export default {
  settings: {
    to: ["asha@example.com", "ravi@example.com, mina@example.com"],
    subject: "New internship",
    body: "Hello,\nhere is a new one.",
  },
  answer: {
    status: 200,
    headers: {},
    body: { id: "18c1f", threadId: "18c1f", labelIds: ["SENT"] },
  },
  output: {
    to: "asha@example.com, ravi@example.com, mina@example.com",
    subject: "New internship",
    messageId: "18c1f",
  },
  badSettings: { to: ["Asha"], subject: " ", body: "" },
};
