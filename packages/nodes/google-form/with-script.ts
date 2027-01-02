import { defineNode, PermanentError, shown, z } from "@z8x/core/node-format";
import { isSigned } from "@z8x/core/triggers";
import { formScript, SIGNATURE_HEADER } from "./script";

const answers = z.object({
  formId: z.string().meta(shown({ title: "Form ID" })),
  formTitle: z.string().meta(shown({ title: "Form title" })),
  responseId: z
    .string()
    .min(1)
    .meta(shown({ title: "Response ID" })),
  timestamp: z.string().meta(shown({ title: "Submitted at" })),
  /** Empty unless the form collects email addresses. */
  respondentEmail: z
    .string()
    .meta(shown({ title: "Respondent email (if collected)" })),
  /** By question. A question with many answers has a list. */
  responses: z
    .record(z.string(), z.json())
    .meta(shown({ title: "All responses (raw)" })),
});

/**
 * The first version, which a script in the form calls. Workflows that were set up
 * with it still use it.
 */
export default defineNode({
  type: "google-form",
  version: 1,
  name: "Google Form Trigger",
  description: "Runs the flow when a Google Form is submitted",
  icon: "googleform.svg",
  input: z
    .object({})
    .describe(
      "Add a small Apps Script to the form so each submission starts this workflow. A new Google Forms Trigger needs no script: there you only choose the form.",
    ),
  output: answers,
  dashboard: {
    about: "Form",
    lines: [
      { label: "Received", text: "Answer from {respondentEmail}" },
      { label: "Received", text: "Answer received" },
    ],
    content: {
      kind: "fields",
      field: "responses",
      one: "answers",
      many: "answers",
      title: "Form response",
    },
    shownOnce: { kept: "formTitle", title: "Form" },
    output: { respondentEmail: "value", formTitle: "value" },
    numbers: [
      { count: "done", one: "answer received", many: "answers received" },
    ],
  },
  start: {
    kind: "webhook",
    // The script does it.
    senderTriesAgain: true,
    verify: ({ request, secret }) =>
      isSigned(request, SIGNATURE_HEADER, secret),
    read({ request }) {
      const answer = answers.safeParse(jsonOf(request.body));
      if (!answer.success) {
        throw new PermanentError("This is not an answer to a Google Form");
      }
      return { items: [answer.data], key: answer.data.responseId };
    },
    setupText: formScript,
  },
});

function jsonOf(body: Uint8Array): unknown {
  try {
    return JSON.parse(new TextDecoder().decode(body));
  } catch {
    return undefined;
  }
}
