import type { WebhookRequest } from "../node-format/define-node";

/** The value in `.env.example`. Everyone can read it, so production refuses it. */
export const EXAMPLE_WEBHOOK_SECRET_KEY =
  "00112233445566778899aabbccddeeff00112233445566778899aabbccddeeff";

const KEY_BYTES = 32;

/** Why a `WEBHOOK_SECRET_KEY` cannot be used in production, or null if it can. */
export function problemWithSecretKey(key: string | undefined): string | null {
  const howTo = "Make one with `openssl rand -hex 32`.";
  if (!key) return `WEBHOOK_SECRET_KEY is not set. ${howTo}`;
  if (key.toLowerCase() === EXAMPLE_WEBHOOK_SECRET_KEY) {
    return `WEBHOOK_SECRET_KEY still has the example value. ${howTo}`;
  }
  if (!/^([0-9a-f]{2})+$/i.test(key) || key.length < KEY_BYTES * 2) {
    return `WEBHOOK_SECRET_KEY must be at least ${KEY_BYTES} random bytes, written as hex. ${howTo}`;
  }
  return null;
}

/**
 * Calculates the secret of one webhook. It is never stored or logged. A new
 * `webhook_token` gives a new secret, and a new key changes every secret.
 *
 * @param key `WEBHOOK_SECRET_KEY`, which only the web app has
 */
export async function webhookSecret(
  key: string,
  webhookToken: string,
): Promise<string> {
  const signature = await crypto.subtle.sign(
    "HMAC",
    await hmacKey(fromHex(key), "sign"),
    new TextEncoder().encode(`webhook-secret:${webhookToken}`),
  );
  return toHex(signature);
}

/**
 * Whether a header holds the right `sha256=<hex>` signature of the exact body.
 * It takes as long for a wrong signature as for a right one.
 */
export async function isSigned(
  request: Pick<WebhookRequest, "headers" | "body">,
  header: string,
  secret: string,
): Promise<boolean> {
  const [, hex] =
    /^sha256=([0-9a-f]{64})$/i.exec(request.headers[header] ?? "") ?? [];
  if (!hex) return false;
  return crypto.subtle.verify(
    "HMAC",
    await hmacKey(new TextEncoder().encode(secret), "verify"),
    fromHex(hex),
    new Uint8Array(request.body),
  );
}

function hmacKey(bytes: Uint8Array<ArrayBuffer>, use: "sign" | "verify") {
  return crypto.subtle.importKey(
    "raw",
    bytes,
    { name: "HMAC", hash: "SHA-256" },
    false,
    [use],
  );
}

// `Uint8Array.fromHex` and `toHex` need a newer Node than ours.
function fromHex(hex: string): Uint8Array<ArrayBuffer> {
  return Uint8Array.from(hex.match(/../g) ?? [], (pair) =>
    Number.parseInt(pair, 16),
  );
}

export function toHex(bytes: ArrayBuffer): string {
  return Array.from(new Uint8Array(bytes), (byte) =>
    byte.toString(16).padStart(2, "0"),
  ).join("");
}
