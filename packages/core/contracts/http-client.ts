import type { Json } from "./json";

export interface HttpRequest {
  method: "GET" | "POST" | "PUT" | "PATCH" | "DELETE";
  url: string;
  query?: Record<string, string>;
  headers?: Record<string, string>;
  /** Sent as JSON, unless it is text or bytes. */
  body?: Json | Uint8Array;
  timeoutMs?: number;
}

export interface HttpResponse {
  status: number;
  headers: Record<string, string>;
  /** Parsed when the answer is JSON, otherwise its text. */
  body: Json;
}

/**
 * The only way out to other apps. It blocks internal addresses and keeps
 * secrets out of logs. It throws the errors in `node-format`: `NoAnswerError`
 * when the request may have arrived but no answer came back.
 */
export interface HttpClient {
  send(request: HttpRequest): Promise<HttpResponse>;
}
