import type { Connection } from "./connection-store";
import type { Json } from "./json";

export interface HttpRequest {
  method: "GET" | "POST" | "PUT" | "PATCH" | "DELETE";
  url: string;
  query?: Record<string, string>;
  headers?: Record<string, string>;
  /** Sent as JSON, unless it is text or bytes. */
  body?: Json | Uint8Array;
  /**
   * For a POST that changes nothing, as some of Google's reads are. It then
   * counts as a read for apps that count reads and writes apart.
   */
  onlyReads?: boolean;
  timeoutMs?: number;
}

export interface HttpResponse {
  status: number;
  headers: Record<string, string>;
  /** Parsed when the answer is JSON, otherwise its text. */
  body: Json;
}

/**
 * The only way out to other apps. It blocks internal addresses, counts calls per
 * connected account, and keeps that account's secrets out of logs.
 *
 * The client throws the errors that mean the same for every app:
 * - 429 is a `BusyError`, with the delay the app asked for. So is reaching our
 *   own limit of calls per account, or per app.
 * - 401 is a `SignInExpiredError`, if the request has a connection. After a
 *   redirect to another host it is not, because that host never got the login.
 * - No answer is a `NoAnswerError`, because the request may have arrived.
 * - An answer above the limit is an `AnswerTooLargeError`. A node that can ask
 *   for less at a time may try that. A request that writes did arrive.
 *
 * It returns every other answer, and the node decides what it means. Apps
 * differ: Google also says “too many requests” with a 403, and after a 500 only
 * the node knows whether a message may have been sent.
 */
export interface HttpClient {
  /**
   * `connection` is the one the request is for, or null if it needs none. The
   * client itself adds a login for any web address (`web-login`). The node of an
   * app adds the secrets of its own connection.
   *
   * `isCheck` says that a look at a watched resource asks, and not a step. Looks
   * may use only a part of the calls of an account.
   */
  send(
    request: HttpRequest,
    connection: Connection | null,
    options?: { isCheck?: boolean },
  ): Promise<HttpResponse>;
}
