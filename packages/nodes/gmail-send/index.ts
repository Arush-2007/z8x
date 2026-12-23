import type { HttpResponse } from "@z8x/core/contracts";
import {
  AnswerTooLargeError,
  BusyError,
  defineNode,
  NoAnswerError,
  PermanentError,
  SignInExpiredError,
  shown,
  z,
} from "@z8x/core/node-format";
import { addressesIn, asMessage, isAddress } from "./email";

const SEND = "https://gmail.googleapis.com/gmail/v1/users/me/messages/send";
const BUSY_MS = 30_000;

const input = z
  .object({
    to: z
      .array(
        z.string("Write an email address").meta(
          shown({
            title: "Recipient",
            field: {
              kind: "text",
              placeholder:
                "name@example.com or @<GOOGLE_FORM_1.respondentEmail>@",
            },
          }),
        ),
        "Add at least one recipient",
      )
      .superRefine((rows, problems) => {
        for (const [index, row] of rows.entries()) {
          const wrong = addressesIn(row).find((one) => !isAddress(one));
          if (wrong === undefined) continue;
          problems.addIssue({
            code: "custom",
            path: [index],
            message: `“${wrong}” is not an email address`,
          });
        }
        if (rows.flatMap(addressesIn).length === 0) {
          problems.addIssue({
            code: "custom",
            message: "Add at least one recipient",
          });
        }
      })
      .meta(
        shown({
          title: "To",
          description:
            "Everybody in this list gets the same email and sees the other addresses.",
          field: { kind: "list", itemName: "recipient" },
        }),
      ),
    subject: z
      .string("Subject is required")
      .trim()
      .min(1, "Subject is required")
      .meta(
        shown({
          title: "Subject",
          field: { kind: "text", placeholder: "Subject line" },
        }),
      ),
    body: z
      .string("Body is required")
      .regex(/\S/, "Body is required")
      .meta(
        shown({
          title: "Body",
          description:
            "Sent as plain text. Web addresses in it can be clicked.",
          field: {
            kind: "long-text",
            placeholder: "Hi @<GOOGLE_FORM_1.responses.Name>@, …",
          },
        }),
      ),
  })
  .describe(
    "Sends an email from your own Gmail account. When several items arrive here, each one sends its own email.",
  );
type Input = z.infer<typeof input>;

/** Sends one email for each item. */
export default defineNode({
  type: "gmail-send",
  version: 1,
  name: "Send Email",
  description: "Sends an email from your Gmail account",
  icon: "gmail.svg",
  connection: {
    app: "google",
    scopes: ["https://www.googleapis.com/auth/gmail.send"],
  },
  input,
  output: z.object({
    to: z.string().meta(shown({ title: "Recipients" })),
    subject: z.string().meta(shown({ title: "Subject" })),
    messageId: z.string().meta(shown({ title: "Message ID" })),
  }),
  sideEffect: "write",
  // Gmail does not recognise a repeated email.
  ifUnsure: "ask",
  atOnce: 1,
  run: async ({ items, connection, tools }) => ({
    items: await Promise.all(
      items.map(async (item) => {
        const email = emailOf(item.input);
        const answer = await tools.http
          .send({
            method: "POST",
            url: SEND,
            query: { prettyPrint: "false" },
            headers: {
              Authorization: `Bearer ${connection.secrets.access_token}`,
            },
            body: { raw: Buffer.from(asMessage(email)).toString("base64url") },
          })
          .catch((error) => {
            throw explained(error);
          });
        if (answer.status < 200 || answer.status >= 300) throw errorFor(answer);
        const { id = "" } = (answer.body ?? {}) as { id?: string };
        return item.output({
          to: email.to.join(", "),
          subject: email.subject,
          messageId: id,
        });
      }),
    ),
  }),
});

const emailOf = ({ to, subject, body }: Input) => ({
  to: [...new Set(to.flatMap(addressesIn))],
  // A value from an earlier step may hold a line break.
  subject: subject.replace(/\s+/g, " "),
  body,
});

const MAY_BE_SENT = "The email may have been sent. Look in the Sent folder";

function explained(error: unknown): unknown {
  if (error instanceof BusyError) {
    return new BusyError(
      `${error.message}. An ordinary Gmail account may send 500 emails a day, and one of Google Workspace 2,000`,
      error.retryAfterMs,
    );
  }
  if (error instanceof NoAnswerError || error instanceof AnswerTooLargeError) {
    return new NoAnswerError(`${error.message}. ${MAY_BE_SENT}`);
  }
  return error;
}

/** Google repeats what went wrong in several places, depending on the API. */
const TOO_MANY =
  /LimitExceeded|quotaExceeded|RATE_LIMIT_EXCEEDED|RESOURCE_EXHAUSTED/i;
const NOT_ALLOWED = /insufficientPermissions|SCOPE_INSUFFICIENT/i;
const SWITCHED_OFF = /SERVICE_DISABLED|accessNotConfigured/;

function errorFor({ status, body }: HttpResponse): Error {
  const { error } = (body ?? {}) as { error?: { message?: string } };
  const details = JSON.stringify(error ?? "");
  const said = error?.message ? `: ${error.message.slice(0, 300)}` : "";

  if (status >= 500 || status === 408) {
    return new NoAnswerError(
      `Gmail answered with the error ${status}${said}. ${MAY_BE_SENT}`,
    );
  }
  if (status === 403 && TOO_MANY.test(details)) {
    return explained(
      new BusyError("Gmail asked to slow down", BUSY_MS),
    ) as Error;
  }
  if (status === 403 && NOT_ALLOWED.test(details)) {
    // The run waits, and goes on by itself once the person has allowed it.
    return new SignInExpiredError(
      "This Google account has not allowed sending emails. Open this step in the workflow and press “Allow”",
    );
  }
  if (status === 403 && SWITCHED_OFF.test(details)) {
    return new PermanentError(
      "The Gmail API is not switched on for this platform",
    );
  }
  if (status === 403 && details.includes("domainPolicy")) {
    return new PermanentError(
      "The administrator of this Google Workspace does not let other apps use Gmail. Ask them to allow it",
    );
  }
  return new PermanentError(`Gmail refused this email${said}`);
}
