import { isIP } from "node:net";
import type {
  Connection,
  HttpClient,
  HttpRequest,
  HttpResponse,
  Json,
} from "@z8x/core/contracts";
import { limits } from "@z8x/core/limits";
import {
  BusyError,
  NoAnswerError,
  NodeError,
  PermanentError,
  SignInExpiredError,
  TemporaryError,
} from "@z8x/core/node-format";
import { Agent, fetch, Headers, type Response } from "undici";
import { guardedLookup, isPublicAddress } from "./addresses";
import { callLimit } from "./call-limit";

const DEFAULT_RETRY_AFTER_MS = 30_000;
const LONGEST_RETRY_AFTER_MS = 60 * 60_000;
const MOST_BYTES = limits.megabytesPerWebAnswer * 1024 * 1024;

export interface HttpOptions {
  /** Internal addresses that may be called anyway. Only for tests. */
  allowedAddresses?: string[];
  log?: (line: string) => void;
}

/** One request on its way, and what is known about it so far. */
interface Sending {
  method: HttpRequest["method"];
  url: URL;
  headers: Headers;
  body: string | Uint8Array | undefined;
  /** An app has acted on it, and only its answer is still to be fetched. */
  delivered: boolean;
}

/** The `HttpClient` that every node uses. `core` describes what it promises. */
export function createHttpClient({
  allowedAddresses = [],
  log = console.log,
}: HttpOptions = {}): HttpClient {
  const isAllowed = (address: string) =>
    isPublicAddress(address) || allowedAddresses.includes(address);
  const agent = new Agent({
    connect: { lookup: guardedLookup(isAllowed), timeout: 10_000 },
  });
  const countCall = callLimit();

  /** Sends to one address, without following a redirect. */
  async function sendOnce(
    { method, url, headers, body, delivered }: Sending,
    signal: AbortSignal,
  ): Promise<Response> {
    const literal = url.hostname.replace(/^\[|\]$/g, "");
    if (isIP(literal) && !isAllowed(literal)) throw internalAddress(url);

    const startedAt = Date.now();
    // Only the host is logged. The rest of an address can hold a secret, as in
    // Telegram's `/bot<token>/`.
    const logResult = (result: string | number) =>
      log(`${method} ${url.host} ${result} ${Date.now() - startedAt}ms`);
    try {
      const response = await fetch(url, {
        method,
        headers,
        body,
        signal,
        redirect: "manual",
        dispatcher: agent,
      });
      logResult(response.status);
      return response;
    } catch (error) {
      const failure = failureToSend(error, url, signal, delivered);
      logResult(failure.name);
      throw failure;
    }
  }

  return {
    async send(request, connection) {
      let sending = prepare(request);
      if (connection) countCall(connection);

      const signal = AbortSignal.timeout(
        request.timeoutMs ?? limits.secondsPerWebRequest * 1000,
      );
      for (let hop = 0; hop <= limits.redirectsPerWebRequest; hop++) {
        const response = await sendOnce(sending, signal);
        const next = redirected(sending, response);
        if (!next) return readAnswer(response, sending, signal, connection);
        await response.body?.cancel();
        sending = next;
      }
      throw new PermanentError(
        `${sending.url.host} redirected more than ${limits.redirectsPerWebRequest} times`,
      );
    },
  };
}

function prepare({
  method,
  url: address,
  query = {},
  headers: given,
  body,
}: HttpRequest): Sending {
  const url = readAddress(address);
  for (const [name, value] of Object.entries(query)) {
    url.searchParams.append(name, value);
  }

  let headers: Headers;
  try {
    headers = new Headers(given);
  } catch {
    // The original error quotes the value, which may be a secret.
    throw new PermanentError(
      "A header has a character that is not allowed, such as a line break",
    );
  }
  // These follow from the address and the body.
  for (const name of [
    "host",
    "connection",
    "content-length",
    "transfer-encoding",
  ]) {
    headers.delete(name);
  }
  if (!headers.has("user-agent")) headers.set("user-agent", "z8x");

  if (body === undefined) {
    return { method, url, headers, body, delivered: false };
  }
  if (method === "GET") {
    throw new PermanentError("A GET request cannot have a body");
  }
  const [bytes, contentType] = encode(body);
  if (!headers.has("content-type")) headers.set("content-type", contentType);
  return { method, url, headers, body: bytes, delivered: false };
}

function readAddress(address: string): URL {
  const url = URL.parse(address);
  if (!url || !["http:", "https:"].includes(url.protocol)) {
    throw new PermanentError(
      "The web address must be complete, such as https://example.com/orders",
    );
  }
  if (url.username || url.password) {
    throw new PermanentError(
      "The web address cannot hold a user name or password. Send them in the Authorization header",
    );
  }
  return url;
}

function encode(
  body: Json | Uint8Array,
): [body: string | Uint8Array, contentType: string] {
  if (body instanceof Uint8Array) return [body, "application/octet-stream"];
  if (typeof body === "string") return [body, "text/plain;charset=UTF-8"];
  return [JSON.stringify(body), "application/json"];
}

/** Where to go next, or null when this answer is not a redirect. */
function redirected(sending: Sending, response: Response): Sending | null {
  const location = response.headers.get("location");
  if (![301, 302, 303, 307, 308].includes(response.status) || !location) {
    return null;
  }
  const target = URL.parse(location, sending.url.href)?.href;
  if (!target) {
    throw new PermanentError(
      `${sending.url.host} redirected to an address that cannot be read`,
    );
  }
  const url = readAddress(target);
  let { method, body, delivered } = sending;
  const headers = new Headers(sending.headers);

  // As in browsers, these mean “done, fetch the result there”. 307 and 308 mean
  // “send the same thing there instead”.
  if (method !== "GET" && response.status < 307) {
    method = "GET";
    body = undefined;
    delivered = true;
    headers.delete("content-type");
  }
  if (url.origin !== sending.url.origin) {
    // Any other header may hold a secret that was meant for the first app.
    for (const name of [...headers.keys()]) {
      if (!["accept", "content-type", "user-agent"].includes(name)) {
        headers.delete(name);
      }
    }
  }
  return { method, url, headers, body, delivered };
}

async function readAnswer(
  response: Response,
  { url, delivered }: Sending,
  signal: AbortSignal,
  connection: Connection | null,
): Promise<HttpResponse> {
  const { status } = response;
  const refusal =
    status === 429
      ? new BusyError(
          `${url.host} asked to slow down`,
          retryAfter(response.headers.get("retry-after")),
        )
      : status === 401 && connection
        ? new SignInExpiredError(`${url.host} no longer accepts the sign-in`)
        : null;
  if (refusal) {
    await response.body?.cancel();
    // These two make the engine send again, which would repeat what was done.
    throw delivered ? answerLost(url) : refusal;
  }

  const text = await readText(response, url, signal);
  return {
    status,
    headers: Object.fromEntries(response.headers),
    body: isJson(response) ? parsedOrText(text) : text,
  };
}

async function readText(
  response: Response,
  url: URL,
  signal: AbortSignal,
): Promise<string> {
  const chunks: Uint8Array[] = [];
  let size = 0;
  try {
    for await (const chunk of response.body ?? []) {
      size += chunk.byteLength;
      if (size > MOST_BYTES) {
        throw new PermanentError(
          `${url.host} answered with more than ${limits.megabytesPerWebAnswer} MB`,
        );
      }
      chunks.push(chunk);
    }
  } catch (error) {
    if (error instanceof NodeError) throw error;
    throw signal.aborted ? tooSlow(url) : answerLost(url);
  }
  return new TextDecoder().decode(Buffer.concat(chunks));
}

function isJson(response: Response): boolean {
  const type = response.headers.get("content-type") ?? "";
  return /^application\/([\w.-]+\+)?json\b/i.test(type);
}

function parsedOrText(text: string): Json {
  try {
    return JSON.parse(text);
  } catch {
    return text;
  }
}

/** The header holds seconds or a date. */
function retryAfter(header: string | null): number {
  if (!header) return DEFAULT_RETRY_AFTER_MS;
  const seconds = Number(header);
  const delay = Number.isNaN(seconds)
    ? Date.parse(header) - Date.now()
    : seconds * 1000;
  if (Number.isNaN(delay)) return DEFAULT_RETRY_AFTER_MS;
  return Math.min(Math.max(delay, 1000), LONGEST_RETRY_AFTER_MS);
}

/** Failures that happen before anything is sent. */
const NOT_SENT = new Set([
  "ENOTFOUND",
  "EAI_AGAIN",
  "ECONNREFUSED",
  "EHOSTUNREACH",
  "ENETUNREACH",
  "UND_ERR_CONNECT_TIMEOUT",
]);

/** The app's certificate is refused before anything is sent. */
const NOT_SECURE = /CERT|^UNABLE_TO_|WRONG_VERSION_NUMBER/;

function failureToSend(
  error: unknown,
  url: URL,
  signal: AbortSignal,
  delivered: boolean,
): NodeError {
  const cause = error instanceof Error ? error.cause : undefined;
  const code = String((cause as { code?: unknown } | undefined)?.code);
  if (code === "INTERNAL_ADDRESS") return internalAddress(url);
  if (delivered) return answerLost(url);
  if (NOT_SENT.has(code)) {
    return new TemporaryError(`${url.host} could not be reached (${code})`);
  }
  if (NOT_SECURE.test(code)) {
    return new PermanentError(
      `${url.host} has no valid certificate for a secure connection (${code})`,
    );
  }
  return signal.aborted ? tooSlow(url) : answerLost(url);
}

const internalAddress = (url: URL) =>
  new PermanentError(
    `${url.host} is an internal address, which is not allowed`,
  );

const tooSlow = (url: URL) =>
  new NoAnswerError(`${url.host} did not answer in time`);

const answerLost = (url: URL) =>
  new NoAnswerError(
    `${url.host} may have received this, but its answer was lost`,
  );
