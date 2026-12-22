import { describe, expect, test } from "vitest";
import webhook from "./index";

const { start } = webhook;
if (start?.kind !== "webhook") throw new Error("It is a webhook");

const secret = "5f".repeat(32);
const bytes = (text: string) => new TextEncoder().encode(text);
const request = (body: string, headers: Record<string, string> = {}) => ({
  method: "POST",
  headers,
  query: {},
  body: bytes(body),
});

/** Signs as a customer would, with the secret as plain text. */
async function sign(body: string, key = secret) {
  const imported = await crypto.subtle.importKey(
    "raw",
    bytes(key),
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["sign"],
  );
  const signature = await crypto.subtle.sign("HMAC", imported, bytes(body));
  const hex = [...new Uint8Array(signature)]
    .map((byte) => byte.toString(16).padStart(2, "0"))
    .join("");
  return `sha256=${hex}`;
}

describe("the signature", () => {
  const verify = (body: string, signature?: string, checkSignature = true) =>
    start.verify({
      request: request(body, signature ? { "x-z8x-signature": signature } : {}),
      input: { checkSignature },
      secret,
    });

  test("is checked only when the customer turned it on", async () => {
    expect(webhook.input.parse({})).toEqual({ checkSignature: false });
    expect(await verify("{}", undefined, false)).toBe(true);
    expect(await verify("{}")).toBe(false);
  });

  test("must be made from this body with this secret", async () => {
    const signature = await sign("नमस्ते");
    expect(await verify("नमस्ते", signature)).toBe(true);
    expect(await verify("नमस्ते", signature.toUpperCase())).toBe(true);
    expect(await verify("changed", signature)).toBe(false);
    expect(await verify("नमस्ते", await sign("नमस्ते", "wrong"))).toBe(false);
    for (const wrong of ["", "sha256=", "sha256=zz", signature.slice(7)]) {
      expect(await verify("नमस्ते", wrong)).toBe(false);
    }
  });
});

describe("reading a request", () => {
  const read = (...args: Parameters<typeof request>) => {
    const started = start.read({
      request: request(...args),
      input: { checkSignature: false },
    });
    if (!started) throw new Error("It starts a run");
    return started;
  };

  test("a body that is not JSON is kept as text", () => {
    expect(read('{"a":1}').items[0]?.body).toEqual({ a: 1 });
    expect(read("a=1&b=2").items[0]?.body).toBe("a=1&b=2");
    expect(read("").items[0]?.body).toBe("");
  });

  test("sign-ins are not saved with the run", () => {
    const headers = {
      authorization: "Bearer s3cret",
      cookie: "session=s3cret",
      "x-z8x-signature": "sha256=00",
      "x-shop": "1",
    };
    expect(read("{}", headers).items[0]?.headers).toEqual({ "x-shop": "1" });
  });

  test("starts one run per request, unless the sender names the event", () => {
    expect(read("{}").key).not.toBe(read("{}").key);
    const headers = { "idempotency-key": "order-7" };
    expect(read("{}", headers).key).toBe("order-7");
  });
});

test("the customer sees the address and the secret", () => {
  const text = start.setupText?.({ address: "https://in.example/t", secret });
  expect(text).toContain("https://in.example/t");
  expect(text).toContain(secret);
});
