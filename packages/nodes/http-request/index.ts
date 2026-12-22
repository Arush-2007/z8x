import { limits } from "@z8x/core/limits";
import {
  defineNode,
  NoAnswerError,
  NodeError,
  type NodeTools,
  PermanentError,
  TemporaryError,
  z,
} from "@z8x/core/node-format";
import { withNumbers } from "./number-fields";

const most = limits.mostSecondsPerWebRequest;

const input = z.object({
  method: z.enum(
    ["GET", "POST", "PUT", "PATCH", "DELETE"],
    "Choose a method, such as GET or POST",
  ),
  url: z
    .string("Write the web address to call")
    .regex(
      /^https?:\/\/\S/i,
      "The web address must start with https:// or http://",
    ),
  /** Added to the address, with special characters made safe. */
  query: z.record(z.string(), z.string()).default({}),
  headers: z.record(z.string(), z.string()).default({}),
  /**
   * Fields, which are always sent as correct JSON, or a text that is sent as it
   * is. A filled-in value can add fields to a JSON text, so write a text only
   * with values that the customer trusts.
   */
  body: z.json().optional(),
  /**
   * Filled-in values are sent as text. The fields listed here are sent as
   * numbers instead, such as `amount` or `items.0.price`.
   */
  numberFields: z
    .array(z.string("Write the name of a field"), "List the fields by name")
    .default([]),
  timeoutSeconds: z.coerce
    .number("The time limit must be a number of seconds")
    .min(1, "The time limit must be at least 1 second")
    .max(most, `The time limit can be at most ${most} seconds`)
    .default(limits.secondsPerWebRequest),
});
type Input = z.infer<typeof input>;

/** Calls any web address, once for each item. */
export default defineNode({
  type: "http-request",
  version: 1,
  name: "HTTP request",
  input,
  output: z.object({
    status: z.number(),
    /** The names are in lower case. */
    headers: z.record(z.string(), z.string()),
    /** Parsed when the answer is JSON, otherwise its text. */
    body: z.json(),
  }),
  sideEffect: "write",
  ifUnsure: "ask",
  run: async ({ items, tools }) => ({
    items: await Promise.all(
      items.map(async (item) => {
        try {
          return item.output(await send(item.input, tools.http));
        } catch (error) {
          // The others may have been sent, so one failure must not fail them.
          if (error instanceof NodeError) return item.fail(error);
          throw error;
        }
      }),
    ),
  }),
});

async function send(settings: Input, http: NodeTools["http"]) {
  const { method, url, query, timeoutSeconds } = settings;
  const onlyReads = method === "GET";
  const answer = await http
    .send({
      method,
      url,
      query,
      timeoutMs: timeoutSeconds * 1000,
      ...(onlyReads ? { headers: settings.headers } : content(settings)),
    })
    .catch((error) => {
      // Reading twice is harmless, so there is no need to ask a person.
      throw onlyReads && error instanceof NoAnswerError
        ? new TemporaryError(error.message)
        : error;
    });

  const { status, body } = answer;
  if (status >= 500) {
    const message = `The app answered with the error ${status}${quote(body)}`;
    throw onlyReads
      ? new TemporaryError(message)
      : new NoAnswerError(`${message}. It may have done what was asked`);
  }
  if (status < 200 || status >= 300) {
    throw new PermanentError(
      `The app refused this with the answer ${status}${quote(body)}`,
    );
  }
  // Cookies are sign-ins, and a step's output is shown in the run's history.
  const { "set-cookie": _cookies, ...headers } = answer.headers;
  return { status, headers, body };
}

/** A text without a type of its own must be JSON, which is what apps expect. */
function content(settings: Input): Pick<Input, "headers" | "body"> {
  const { headers } = settings;
  if (settings.body === "" || settings.body === undefined) return { headers };
  const body = withNumbers(settings.body, settings.numberFields);
  if (typeof body !== "string") return { headers, body };
  const hasType = Object.keys(headers).some(
    (name) => name.toLowerCase() === "content-type",
  );
  if (hasType) return { headers, body };
  try {
    JSON.parse(body);
  } catch {
    throw new PermanentError(
      "The body is not correct JSON. A filled-in value may hold a quote or a line break: fill in fields instead of one text. To send plain text, add a Content-Type header",
    );
  }
  return { headers: { ...headers, "content-type": "application/json" }, body };
}

function quote(body: unknown): string {
  const text = typeof body === "string" ? body : JSON.stringify(body);
  return text.trim() === "" ? "" : `: ${text.slice(0, 300)}`;
}
