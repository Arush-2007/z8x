import type { JsonObject } from "../contracts/json";
import type { TriggerStore, WebhookAnswer } from "../contracts/trigger-store";
import { limits } from "../limits";
import type {
  AnyNode,
  Started,
  WebhookRequest,
} from "../node-format/define-node";
import { PermanentError } from "../node-format/errors";
import type { NodeList } from "../node-format/node-list";
import { duplicateKey } from "./duplicate-key";
import { messageOf } from "./message";
import { within } from "./timeout";
import { webhookSecret } from "./webhook-secret";

/** A webhook as it arrived, whatever received it. */
export interface RawWebhook extends WebhookRequest {
  /** Ends with the trigger's `webhook_token`. */
  path: string;
}

export interface IntakeAnswer {
  status: number;
  message: string;
  /** When a sender that was refused for now may try again. */
  retryAfterSeconds?: number;
}

export interface IntakeContext {
  triggers: TriggerStore;
  nodes: NodeList;
  /** `WEBHOOK_SECRET_KEY`. */
  secretKey: string;
}

/** After this long without an answer, the database counts as unreachable. */
const DATABASE_TIMEOUT_MS = 10_000;

/**
 * Takes one webhook in: finds its trigger, checks the signature, and adds the
 * run, or keeps it while the workflow is stopped. The answer is 2xx only once the
 * run is saved, when there is nothing to start, or when no more events are kept
 * and the sender would not try again. After any 5xx the sender should try again.
 */
export async function receiveWebhook(
  webhook: RawWebhook,
  { triggers, nodes, secretKey }: IntakeContext,
): Promise<IntakeAnswer> {
  if (webhook.body.byteLength > limits.webhookBodyBytes) return tooLarge;

  const token = webhook.path.split("/").filter(Boolean).at(-1);
  if (!token) return unknownAddress;
  const found = await fromDatabase(triggers.findWebhook(token));
  if ("unreachable" in found) return tryLater;

  const trigger = found.value;
  const node = trigger && nodes.find(trigger.type, trigger.version);
  if (!trigger || node?.start?.kind !== "webhook") return unknownAddress;
  // A normal answer, because some senders switch a webhook off after an error,
  // and it would stay off when the customer comes back.
  if (!trigger.active) return ignored;

  let started: Started<JsonObject> | null;
  try {
    const request: WebhookRequest = {
      method: webhook.method,
      headers: Object.fromEntries(
        Object.entries(webhook.headers).map(([name, value]) => [
          name.toLowerCase(),
          value,
        ]),
      ),
      query: webhook.query,
      body: webhook.body,
    };
    const input = node.input.parse(trigger.settings);
    const secret = await webhookSecret(secretKey, token);
    if (!(await node.start.verify({ request, input, secret }))) {
      return wrongSignature;
    }
    started = readItems(node, node.start.read({ request, input }));
  } catch (error) {
    if (error instanceof PermanentError) {
      return { status: 400, message: error.message };
    }
    // Ours to mend. The sender may try again until it is.
    console.error(`Trigger ${trigger.id} could not read a webhook:`, error);
    return { status: 500, message: "We could not read this webhook" };
  }
  if (!started) return ignored;

  const saved = await fromDatabase(
    triggers.startFromWebhook(trigger, {
      triggerId: trigger.id,
      items: started.items,
      duplicateKey: await duplicateKey(trigger.id, [started.key]),
      depth: 0,
    }),
  );
  if ("unreachable" in saved) return tryLater;
  // A sender that tries again keeps the event until there is room for it. Any
  // other would only take it for a broken address, and might switch it off.
  if (saved.value === "full") {
    return node.start.senderTriesAgain ? noRoom : ignored;
  }
  return answers[saved.value];
}

/** Keeps only what the node's output describes. */
function readItems(
  node: AnyNode,
  started: Started<JsonObject> | null,
): Started<JsonObject> | null {
  return (
    started && {
      ...started,
      items: started.items.map((item) => node.output.parse(item)),
    }
  );
}

async function fromDatabase<Value>(
  work: Promise<Value>,
): Promise<{ value: Value } | { unreachable: true }> {
  try {
    return { value: await within(DATABASE_TIMEOUT_MS, work) };
  } catch (error) {
    // Only the message: a query's details could hold the customer's data.
    console.error("A webhook could not be saved:", messageOf(error));
    return { unreachable: true };
  }
}

const unknownAddress = { status: 404, message: "Unknown address" };
const wrongSignature = { status: 401, message: "Wrong signature" };
const ignored = { status: 200, message: "Received, but not started" };
const tooLarge = { status: 413, message: "Too large" };
const tryLater = { status: 503, message: "Try again", retryAfterSeconds: 60 };

const noRoom = {
  status: 503,
  message: "No more events are kept while this workflow is stopped",
  retryAfterSeconds: 60 * 60,
};

const answers: Record<Exclude<WebhookAnswer, "full">, IntakeAnswer> = {
  started: { status: 200, message: "Received" },
  kept: { status: 200, message: "Received" },
  duplicate: { status: 200, message: "Received before" },
  ignored,
  "too-many": {
    status: 429,
    message: "Too many requests",
    retryAfterSeconds: 60,
  },
};
