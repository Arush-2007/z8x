import {
  BusyError,
  PermanentError,
  TemporaryError,
} from "@z8x/core/node-format";
import { afterEach, expect, test, vi } from "vitest";
import { resendEmailSender, resendSettings } from ".";

afterEach(() => vi.unstubAllGlobals());

const email = {
  id: "email-1",
  to: "asha@example.com",
  subject: "Hello",
  text: "Hello",
  html: "<p>Hello</p>",
};

/** Sends one email, and Resend answers this. */
async function send(status: number, body: object, headers = {}) {
  const fetch = vi.fn(async (_url: string, _request: RequestInit) =>
    Response.json(body, { status, headers }),
  );
  vi.stubGlobal("fetch", fetch);
  const sender = resendEmailSender({ apiKey: "key", from: "Us <a@b.example>" });
  const error = await sender.send(email).catch((thrown: unknown) => thrown);
  return { error, request: fetch.mock.calls[0]?.[1] };
}

test("the id of the email keeps a second try from arriving twice", async () => {
  const { error, request } = await send(200, { id: "1" });
  expect(error).toBeUndefined();
  expect(request?.headers).toMatchObject({
    Authorization: "Bearer key",
    "Idempotency-Key": "email-1",
  });
  const { id: _, to, ...content } = email;
  expect(JSON.parse(String(request?.body))).toEqual({
    ...content,
    from: "Us <a@b.example>",
    to: [to],
  });
});

test.each([
  [422, { name: "validation_error", message: "Invalid `to`" }, PermanentError],
  [
    400,
    { name: "validation_error", message: "API key is invalid" },
    TemporaryError,
  ],
  [401, { name: "missing_api_key", message: "Missing" }, TemporaryError],
  [
    403,
    { name: "validation_error", message: "The domain is not verified" },
    TemporaryError,
  ],
  [
    409,
    { name: "concurrent_idempotent_requests", message: "Wait" },
    TemporaryError,
  ],
  [429, { name: "daily_quota_exceeded", message: "Too many" }, BusyError],
  [500, {}, TemporaryError],
])("after %i %o the loop knows what to do", async (status, body, kind) => {
  const { error } = await send(status, body);
  expect(error).toBeInstanceOf(kind);
  expect(String(error)).not.toContain("asha@example.com");
});

test("an email that was accepted under another setting is done", async () => {
  const answer = { name: "invalid_idempotent_request", message: "Different" };
  expect((await send(409, answer)).error).toBeUndefined();
});

test("Resend says how long to wait", async () => {
  const { error } = await send(429, {}, { "retry-after": "7" });
  expect(error).toMatchObject({ retryAfterMs: 7_000 });
});

test("half of the settings is a mistake", () => {
  expect(resendSettings({})).toBeNull();
  expect(() => resendSettings({ EMAIL_FROM: "a@b.example" })).toThrow(
    "RESEND_API_KEY",
  );
  expect(() => resendSettings({ RESEND_API_KEY: "key" })).toThrow("EMAIL_FROM");
});
