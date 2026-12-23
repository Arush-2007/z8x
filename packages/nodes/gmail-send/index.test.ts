import type { HttpRequest, HttpResponse, Json } from "@z8x/core/contracts";
import {
  AnswerTooLargeError,
  BusyError,
  failureOf,
  inputItems,
  type NodeTools,
} from "@z8x/core/node-format";
import { describe, expect, test } from "vitest";
import node from ".";
import { asMessage } from "./email";

const email = {
  to: ["asha@example.com"],
  subject: "New internship",
  body: "Hello",
};

/** Sends one email. Gmail gives this answer, or fails like this. */
async function send(
  settings: object = {},
  answer: Partial<HttpResponse> | Error = { body: { id: "m1" } },
) {
  const asked: HttpRequest[] = [];
  const http: NodeTools["http"] = {
    async send(request) {
      asked.push(request);
      if (answer instanceof Error) throw answer;
      return { status: 200, headers: {}, body: null, ...answer };
    },
  };
  const result = await node.run?.({
    items: inputItems([
      { input: node.input.parse({ ...email, ...settings }), key: "key-1" },
    ]),
    connection: {
      id: "connection-1",
      app: "google",
      secrets: { access_token: "token" },
    },
    tools: { http } as unknown as NodeTools,
    resumed: null,
  });
  if (!result || !("items" in result)) throw new Error("It gave no items");
  const { raw = "" } = (asked[0]?.body ?? {}) as { raw?: string };
  return {
    asked,
    items: result.items,
    message: Buffer.from(raw, "base64url").toString(),
  };
}

/** The header lines and the text of a message, decoded as a mail program does. */
function read(message: string) {
  const [head = "", content = ""] = message.split("\r\n\r\n");
  const lines = head.replace(/\r\n /g, " ").split("\r\n");
  const decoded = lines.map((line) =>
    line
      .replace(/\?= =\?/g, "?==?")
      .replace(/=\?UTF-8\?B\?(.*?)\?=/g, (_, word) =>
        Buffer.from(word, "base64").toString(),
      ),
  );
  return { head: decoded, text: Buffer.from(content, "base64").toString() };
}

const problemsWith = (settings: object) =>
  node.input
    .safeParse({ ...email, ...settings })
    .error?.issues.map(({ path, message }) => `${path.join(".")}: ${message}`);

describe("the message", () => {
  test("is sent once, with the login of the step", async () => {
    const { asked, message, items } = await send();
    expect(asked).toHaveLength(1);
    expect(asked[0]).toMatchObject({
      method: "POST",
      url: "https://gmail.googleapis.com/gmail/v1/users/me/messages/send",
      headers: { Authorization: "Bearer token" },
    });
    expect(read(message)).toEqual({
      head: [
        "To: asha@example.com",
        "Subject: New internship",
        "MIME-Version: 1.0",
        "Content-Type: text/plain; charset=UTF-8",
        "Content-Transfer-Encoding: base64",
      ],
      text: "Hello",
    });
    expect(items).toMatchObject([{ data: { messageId: "m1" } }]);
  });

  test("keeps every language and sign, in short lines of ASCII", () => {
    const subject = `नई इंटर्नशिप 🎉 ${"लंबा विषय ".repeat(20)}`.trim();
    const body = `नमस्ते\nआशा,\r\n${"₹500 ".repeat(100)}`;
    const message = asMessage({ to: ["a@example.com"], subject, body });
    expect(message).toMatch(/^[\x20-\x7e\r\n]*$/);
    const longest = message.split("\r\n").map(({ length }) => length);
    expect(Math.max(...longest)).toBeLessThanOrEqual(76);
    const { head, text } = read(message);
    expect(head[1]).toBe(`Subject: ${subject}`);
    expect(text).toBe(body.replace("\nआशा", "\r\nआशा"));
  });

  test("a value cannot add a line, such as a hidden recipient", async () => {
    const { message, items } = await send({
      subject: "Hi\r\nBcc: eve@example.com",
    });
    expect(read(message).head).toHaveLength(5);
    expect(items).toMatchObject([
      { data: { subject: "Hi Bcc: eve@example.com" } },
    ]);
    expect(
      problemsWith({ to: ["a@example.com\r\nBcc: eve@example.com"] }),
    ).toEqual(["to.0: “Bcc: eve@example.com” is not an email address"]);
    // This would otherwise be decoded by the mail program.
    expect(
      read(asMessage({ ...email, subject: "=?UTF-8?B?SGk=?=" })).head[1],
    ).toBe("Subject: =?UTF-8?B?SGk=?=");
  });
});

describe("recipients", () => {
  test("may be several in one value, and each gets it once", async () => {
    const { message } = await send({
      to: [" a@example.com; b@example.com", "", "a@example.com"],
    });
    expect(read(message).head[0]).toBe("To: a@example.com, b@example.com");
  });

  test("must be there, and be addresses", () => {
    expect(problemsWith({ to: ["", " "] })).toEqual([
      "to: Add at least one recipient",
    ]);
    expect(problemsWith({ to: [] })).toEqual([
      "to: Add at least one recipient",
    ]);
    expect(problemsWith({ to: ["a@example.com", "Asha", "a@b"] })).toEqual([
      "to.1: “Asha” is not an email address",
      "to.2: “a@b” is not an email address",
    ]);
    for (const good of ["o'neil+jobs@mail.example.co.in", "a_b@x-y.org"]) {
      expect(problemsWith({ to: [good] })).toBeUndefined();
    }
  });
});

describe("when Gmail does not send it", () => {
  const refusal = (reason: string, message = "No."): Json => ({
    error: { code: 403, message, errors: [{ reason }] },
  });
  /** What the engine does about it, and what the person reads. */
  const failure = async (answer: Partial<HttpResponse> | Error) => {
    const error = await send({}, answer).then(
      () => null,
      (error: Error) => error,
    );
    return { ...failureOf(error, "write"), message: error?.message };
  };

  test("a missing permission waits for the person", async () => {
    for (const body of [
      refusal("insufficientPermissions"),
      {
        error: {
          status: "PERMISSION_DENIED",
          details: [{ reason: "ACCESS_TOKEN_SCOPE_INSUFFICIENT" }],
        },
      },
    ]) {
      expect(await failure({ status: 403, body })).toMatchObject({
        kind: "sign-in-expired",
        message: expect.stringContaining("press “Allow”"),
      });
    }
  });

  test("a limit is tried again, and named", async () => {
    for (const answer of [
      { status: 403, body: refusal("userRateLimitExceeded") },
      { status: 403, body: refusal("dailyLimitExceeded") },
      new BusyError("gmail.googleapis.com asked to slow down", 1000),
    ]) {
      expect(await failure(answer)).toMatchObject({
        kind: "busy",
        message: expect.stringContaining("500 a day"),
      });
    }
    // Our own limit has nothing to do with it.
    const ours = new BusyError("This Google account has reached its 60", 1000);
    expect(await failure(ours)).toMatchObject({
      kind: "busy",
      message: ours.message,
    });
  });

  test("a person is asked when it may have been sent", async () => {
    for (const answer of [
      { status: 500, body: refusal("backendError") },
      { status: 408 },
      new AnswerTooLargeError("Too long"),
    ]) {
      expect(await failure(answer)).toMatchObject({
        kind: "unknown",
        message: expect.stringContaining("Sent folder"),
      });
    }
  });

  test("the token is never quoted", async () => {
    for (const status of [400, 500]) {
      const body = refusal("x", `${"a".repeat(296)}token is wrong`);
      const { message } = await failure({ status, body });
      expect(message).toContain("•••");
      expect(message).not.toContain("tok");
    }
  });

  test("anything else fails at once, with the reason", async () => {
    for (const [answer, message] of [
      [
        { status: 400, body: refusal("invalidArgument", "Invalid To header") },
        "Gmail refused this email: Invalid To header",
      ],
      [
        { status: 403, body: refusal("domainPolicy") },
        expect.stringContaining("administrator"),
      ],
      [
        { status: 403, body: refusal("accessNotConfigured") },
        "The Gmail API is not switched on for this platform",
      ],
    ] as const) {
      expect(await failure(answer)).toMatchObject({
        kind: "permanent",
        message,
      });
    }
  });
});
