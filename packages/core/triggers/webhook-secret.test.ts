import { expect, test } from "vitest";
import {
  EXAMPLE_WEBHOOK_SECRET_KEY,
  isSigned,
  problemWithSecretKey,
  webhookSecret,
} from "./webhook-secret";

const key = "a1".repeat(32);

test("the secret is the HMAC of the webhook's token, as OpenSSL makes it", async () => {
  // printf 'webhook-secret:token-1' | openssl dgst -sha256 -mac HMAC -macopt hexkey:a1a1…
  expect(await webhookSecret(key, "token-1")).toBe(
    "f11a5112fd1aa7e8e87b3e426fec7bb15821326bfb8da4fa76003c2c8fe0510e",
  );
});

test("another token or another key gives another secret", async () => {
  const secrets = await Promise.all([
    webhookSecret(key, "token-1"),
    webhookSecret(key, "token-2"),
    webhookSecret("b2".repeat(32), "token-1"),
  ]);
  expect(new Set(secrets).size).toBe(3);
});

test("only a full, correct signature of the exact body is accepted", async () => {
  const body = new TextEncoder().encode('{"name":"José 🎉"}');
  // printf '{"name":"José 🎉"}' | openssl dgst -sha256 -hmac secret
  const right =
    "sha256=f6d33b90d7fd2bac41a04ea891a7cef990f05c3aa45574de659d2920df1d8151";
  const check = (signature: string | undefined, bytes = body) =>
    isSigned(
      { headers: signature ? { "x-sign": signature } : {}, body: bytes },
      "x-sign",
      "secret",
    );

  expect(await check(right)).toBe(true);
  expect(await check(right, body.slice(1))).toBe(false);
  expect(await check(right.slice(0, -2))).toBe(false);
  expect(await check(right.replace("sha256=", ""))).toBe(false);
  expect(await check(undefined)).toBe(false);
});

test("a key that is missing, public or short is refused", () => {
  expect(problemWithSecretKey(key)).toBeNull();
  expect(problemWithSecretKey(undefined)).toContain("not set");
  expect(problemWithSecretKey(EXAMPLE_WEBHOOK_SECRET_KEY)).toContain("example");
  expect(problemWithSecretKey("a1".repeat(31))).toContain("32 random bytes");
  expect(problemWithSecretKey("z".repeat(64))).toContain("32 random bytes");
});
