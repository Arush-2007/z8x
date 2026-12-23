import { isIP } from "node:net";
import { type LoginHeader, loginHeader } from "@z8x/core/connections";
import type {
  Connection,
  HttpClient,
  HttpRequest,
  HttpResponse,
  Json,
} from "@z8x/core/contracts";
import { limits } from "@z8x/core/limits";
import {
  AnswerTooLargeError,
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
import { redirectRules } from "./redirect";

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
  /** The header of the login, which only the first host may get. */
  loginHeader: string | undefined;
  /**
   * Still to the host that the request was made for, which may get the headers
   * that can hold a secret.
   */
  isTrusted: boolean;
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
    async send(request, connection, { isCheck = false } = {}) {
      const login = connection && loginHeader(connection);
      let sending = prepare(request, login);
      if (connection) {
        const isRead = request.method === "GET" || request.onlyReads === true;
        countCall(connection, { isRead, isCheck });
      }

      const signal = AbortSignal.timeout(
        request.timeoutMs ?? limits.secondsPerWebRequest * 1000,
      );
      for (let hop = 0; hop <= limits.redirectsPerWebRequest; hop++) {
        const response = await sendOnce(sending, signal);
        const next = redirected(sending, response);
        if (!next) {
          const answer = await readAnswer(
            response,
            sending,
            signal,
            connection,
          );
          return login ? withoutSecrets(answer, login.secrets) : answer;
        }
        await response.body?.cancel();
        sending = next;
      }
      throw new PermanentError(
        `${sending.url.host} redirected more than ${limits.redirectsPerWebRequest} times`,
      );
    },
  };
}

function prepare(
  { method, url: address, query = {}, headers: given, body }: HttpRequest,
  login: LoginHeader | null,
): Sending {
  const url = readAddress(address);
  for (const [name, value] of Object.entries(query)) {
    url.searchParams.append(name, value);
  }

  let headers: Headers;
  try {
    headers = new Headers(given);
    if (login) headers.set(login.name, login.value);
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

  const first = {
    method,
    url,
    loginHeader: login?.name.toLowerCase(),
    isTrusted: true,
    delivered: false,
  };
  if (body === undefined) return { ...first, headers, body };
  if (method === "GET") {
    throw new PermanentError("A GET request cannot have a body");
  }
  const [bytes, contentType] = encode(body);
  if (!headers.has("content-type")) headers.set("content-type", contentType);
  return { ...first, headers, body: bytes };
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
  const { fetchesResult, keepsHeaders } = redirectRules(
    sending.method,
    response.status,
    sending.url,
    url,
  );
  const headers = new Headers(sending.headers);
  if (!keepsHeaders) {
    // Any other header may hold a secret that was meant for the first app.
    for (const name of [...headers.keys()]) {
      if (
        name === sending.loginHeader ||
        !["accept", "content-type", "user-agent"].includes(name)
      ) {
        headers.delete(name);
      }
    }
  }
  const isTrusted = sending.isTrusted && keepsHeaders;
  if (!fetchesResult) return { ...sending, url, headers, isTrusted };
  headers.delete("content-type");
  return {
    ...sending,
    method: "GET",
    url,
    headers,
    body: undefined,
    isTrusted,
    delivered: true,
  };
}

async function readAnswer(
  response: Response,
  { url, isTrusted, delivered }: Sending,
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
      : // Another host never got the login, so it says nothing about it.
        status === 401 && connection && isTrusted
        ? new SignInExpiredError(
            `${url.host} did not accept the login. It may be wrong or expired`,
          )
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

/** Too short to tell from other text, and too short to be a real key. */
const SHORTEST_SECRET = 6;

/**
 * Some apps repeat the key they got, such as in “wrong key: …”. What a step gives
 * is shown to people and saved, so the key is taken out of it.
 */
function withoutSecrets(answer: HttpResponse, all: string[]): HttpResponse {
  const secrets = all.filter(({ length }) => length >= SHORTEST_SECRET);
  const clean = (value: Json): Json => {
    if (typeof value === "string") {
      return secrets.reduce(
        (text, secret) => text.replaceAll(secret, "•••"),
        value,
      );
    }
    if (Array.isArray(value)) return value.map(clean);
    if (value !== null && typeof value === "object") {
      return Object.fromEntries(
        Object.entries(value).map(([key, inner]) => [
          clean(key) as string,
          clean(inner),
        ]),
      );
    }
    return value;
  };
  return {
    status: answer.status,
    headers: clean(answer.headers) as Record<string, string>,
    body: clean(answer.body),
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
        throw new AnswerTooLargeError(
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
