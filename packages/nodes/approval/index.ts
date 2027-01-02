import type { Question } from "@z8x/core/engine";
import { limits } from "@z8x/core/limits";
import { defineNode, PermanentError, shown, z } from "@z8x/core/node-format";

const DAY = 24 * 60 * 60_000;
const most = limits.daysPerWait;

/** Asks a person whether a text is right, before anything is done with it. */
export default defineNode({
  type: "approval",
  version: 1,
  name: "Approval",
  description: "Ask a person to read, change and approve a text",
  icon: "user-check",
  iconColour: "green",
  input: z
    .object({
      question: z
        .string("Write what you have to decide")
        .trim()
        .min(1, "Write what you have to decide")
        .default("Is this right?")
        .meta(
          shown({
            title: "Question",
            description: "Shown above the text, and in the email.",
            field: { kind: "text", placeholder: "Send this offer?" },
          }),
        ),
      text: z
        .string("Write the text to approve")
        .refine(
          (text) => text.trim() !== "",
          "There is no text to approve. Write one, or insert a value from a previous node",
        )
        .meta(
          shown({
            title: "Text to approve",
            description:
              "You can change it before you approve it. The steps after this one use it as you approved it.",
            field: {
              kind: "long-text",
              placeholder: "@<FORMAT_TEXT_1.text>@",
            },
          }),
        ),
      days: z.coerce
        .number("Write the number of days")
        .positive("Write a number of days above 0")
        .max(most, `A question can stay open for at most ${most} days`)
        .default(7)
        .meta(
          shown({
            title: "Days to answer",
            description:
              "Without an answer by then, it goes on as if you had said no.",
            field: { kind: "number" },
          }),
        ),
    })
    .describe(
      "Pause the run until you have read a text and approved or rejected it. You get an email with a link, and find the question in the bell and on the page of the run. Other paths of the run that are not done yet wait too. If several items arrive, they get one answer together, and you see the question and the text of each.",
    ),
  output: z.object({
    text: z.string().meta(shown({ title: "Text, as you approved it" })),
    answer: z
      .string()
      .meta(shown({ title: "Answer (approved, rejected or expired)" })),
  }),
  dashboard: {
    about: "Approval",
    output: { answer: "value" },
    numbers: [
      {
        count: "done",
        one: "approved",
        many: "approved",
        when: { kept: "answer", is: "approved" },
      },
      {
        count: "done",
        one: "rejected",
        many: "rejected",
        when: { kept: "answer", is: "rejected" },
      },
      {
        count: "done",
        one: "expired",
        many: "expired",
        when: { kept: "answer", is: "expired" },
      },
      { count: "waiting", one: "waiting", many: "waiting" },
    ],
    lines: [
      {
        label: "Approved",
        text: "approved after {took}",
        when: { kept: "answer", is: "approved" },
      },
      {
        label: "Rejected",
        text: "rejected after {took}",
        when: { kept: "answer", is: "rejected" },
        isQuiet: true,
      },
      {
        label: "Expired",
        text: "No answer within {setting.days|day|days}",
        when: { kept: "answer", is: "expired" },
        isQuiet: true,
      },
      { label: "Expired", text: "No answer in time", isQuiet: true },
    ],
  },
  sideEffect: "none",
  branches: ["approved", "rejected"],
  branchNames: () => ({ approved: "Approved", rejected: "Rejected" }),
  run: ({ items, resumed }) => {
    if (resumed?.after !== "ask") {
      const [first] = items;
      const title = first?.input.question ?? "";
      const isSame = items.every(({ input }) => input.question === title);
      // One answer counts for all, so nobody may think that it is only for one.
      const content: Question = {
        title: isSame
          ? title
          : `${items.length} questions with one answer, the first: ${title}`,
        texts: items.map(({ key, input }) => ({
          key,
          text: input.text,
          ...(!isSame && { title: input.question }),
        })),
      };
      const days = first?.input.days ?? 0;
      return {
        outcome: "ask",
        content,
        expiresAt: new Date(Date.now() + days * DAY),
      };
    }
    const { answer } = resumed;
    if (answer !== "approved") {
      return {
        items: items.map((item) =>
          item.output(
            { text: item.input.text, answer },
            { branch: "rejected" },
          ),
        ),
      };
    }
    // What the settings give now may be another text than the one approved.
    const { texts } = resumed.edits as Question;
    const approved = new Map(texts.map(({ key, text }) => [key, text]));
    return {
      items: items.map((item) => {
        const text = approved.get(item.key);
        return text === undefined
          ? item.fail(new PermanentError("Nobody was asked about this item"))
          : item.output({ text, answer }, { branch: "approved" });
      }),
    };
  },
});
