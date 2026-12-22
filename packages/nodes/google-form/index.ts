import { defineNode, PermanentError, z } from "@z8x/core/node-format";
import { isSigned } from "@z8x/core/triggers";
import { formScript, SIGNATURE_HEADER } from "./script";

const answers = z.object({
  formId: z.string(),
  formTitle: z.string(),
  responseId: z.string().min(1),
  timestamp: z.string(),
  /** Empty unless the form collects email addresses. */
  respondentEmail: z.string(),
  /** By question. A question with many answers has a list. */
  responses: z.record(z.string(), z.json()),
});

/** Starts a workflow for every answer to a Google Form. */
export default defineNode({
  type: "google-form",
  version: 1,
  name: "Google Form",
  input: z.object({}),
  output: answers,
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
