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

const HOST = "gmail.googleapis.com";
const SEND = `https://${HOST}/gmail/v1/users/me/messages/send`;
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
  dashboard: {
    about: "Email",
    lines: [
      { label: "Failed", text: "{to}", when: { status: "failed" } },
      { label: "Sent", text: "{to}", below: "{subject}" },
    ],
    each: {
      one: "email",
      many: "emails",
      searchBy: "to",
      searchName: "email address",
    },
    output: { to: "value", subject: "value" },
    numbers: [
      { count: "done", one: "email sent", many: "emails sent", isMain: true },
      {
        count: "different",
        of: "to",
        one: "person reached",
        many: "people reached",
        isMain: true,
      },
    ],
  },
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
        if (answer.status < 200 || answer.status >= 300) {
          throw errorFor(answer, connection.secrets.access_token ?? "");
        }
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
  // Our own limit of calls a minute does not name the host.
  if (error instanceof BusyError && error.message.includes(HOST)) {
    return tooMany(error.retryAfterMs);
  }
  if (error instanceof NoAnswerError || error instanceof AnswerTooLargeError) {
    return new NoAnswerError(`${error.message}. ${MAY_BE_SENT}`);
  }
  return error;
}

/** Google may answer that an email was sent, and still drop it, for some minutes. */
const tooMany = (retryAfterMs: number) =>
  new BusyError(
    "Gmail takes no more emails from this account at the moment. An ordinary account may send 500 a day, and one of Google Workspace 2,000. If that limit is reached, emails of the last few minutes before may be lost too, although they count as sent",
    retryAfterMs,
  );

/** Google repeats what went wrong in several places, depending on the API. */
const TOO_MANY =
  /LimitExceeded|quotaExceeded|RATE_LIMIT_EXCEEDED|RESOURCE_EXHAUSTED/i;
const NOT_ALLOWED = /insufficientPermissions|SCOPE_INSUFFICIENT/i;
const SWITCHED_OFF = /SERVICE_DISABLED|accessNotConfigured/;

function errorFor({ status, body }: HttpResponse, token: string): Error {
  const { error } = (body ?? {}) as { error?: { message?: string } };
  const details = JSON.stringify(error ?? "");
  // What a step says is saved and shown to people, so the token may not be in it.
  const message = token
    ? error?.message?.replaceAll(token, "•••")
    : error?.message;
  const said = message ? `: ${message.slice(0, 300)}` : "";

  if (status >= 500 || status === 408) {
    return new NoAnswerError(
      `Gmail answered with the error ${status}${said}. ${MAY_BE_SENT}`,
    );
  }
  if (status === 403 && TOO_MANY.test(details)) {
    return tooMany(BUSY_MS);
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
