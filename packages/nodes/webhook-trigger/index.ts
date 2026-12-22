import { defineNode, z } from "@z8x/core/node-format";

const SIGNATURE = "x-z8x-signature";

/** Sign-ins and signatures. A run's data is shown in its history. */
const NOT_KEPT = ["authorization", "proxy-authorization", "cookie", SIGNATURE];

/**
 * Starts when another program sends a POST to the trigger's own address. The
 * address holds a secret token, so a signature is an extra that the customer can
 * turn on.
 */
export default defineNode({
  type: "webhook-trigger",
  version: 1,
  name: "Webhook",
  input: z.object({
    checkSignature: z
      .boolean("Choose whether to check signatures")
      .default(false),
  }),
  output: z.object({
    /** Parsed when it is JSON, otherwise its text. */
    body: z.json(),
    /** The names are in lower case. */
    headers: z.record(z.string(), z.string()),
    query: z.record(z.string(), z.string()),
  }),
  start: {
    kind: "webhook",
    senderTriesAgain: false,
    verify: ({ request, input, secret }) =>
      !input.checkSignature ||
      isSigned(request.body, request.headers[SIGNATURE], secret),
    read: ({ request }) => ({
      items: [
        {
          body: parsedOrText(new TextDecoder().decode(request.body)),
          headers: Object.fromEntries(
            Object.entries(request.headers).filter(
              ([name]) => !NOT_KEPT.includes(name),
            ),
          ),
          query: request.query,
        },
      ],
      // Every request starts a run, unless the sender says it is a repeat.
      key: request.headers["idempotency-key"] || crypto.randomUUID(),
    }),
    setupText: ({ address, secret }) => `Send a POST request to:
${address}

If your program may send the same event twice, add the header Idempotency-Key with the event's own id. Only the first one starts a run.

If you turn on “check signature”, also add this header to every request:
X-Z8x-Signature: sha256=<signature>
The signature is the HMAC-SHA256 of the exact body, written as hex. The key is this secret, used as plain text:
${secret}`,
  },
});

async function isSigned(
  body: Uint8Array,
  header: string | undefined,
  secret: string,
): Promise<boolean> {
  const [, hex] = /^sha256=([0-9a-f]{64})$/i.exec(header ?? "") ?? [];
  if (!hex) return false;
  const signature = Uint8Array.from(hex.match(/../g) ?? [], (byte) =>
    Number.parseInt(byte, 16),
  );
  const key = await crypto.subtle.importKey(
    "raw",
    new TextEncoder().encode(secret),
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["verify"],
  );
  // Takes the same time for right and wrong signatures.
  return crypto.subtle.verify("HMAC", key, signature, new Uint8Array(body));
}

function parsedOrText(text: string) {
  try {
    return JSON.parse(text);
  } catch {
    return text;
  }
}
