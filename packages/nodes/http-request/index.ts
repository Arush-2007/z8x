import { limits } from "@z8x/core/limits";
import {
  AnswerTooLargeError,
  defineNode,
  NoAnswerError,
  NodeError,
  type NodeTools,
  PermanentError,
  shown,
  TemporaryError,
  z,
} from "@z8x/core/node-format";
import { withNumbers } from "./number-fields";

const most = limits.mostSecondsPerWebRequest;

/** These settings do nothing for a GET, because it sends no body. */
const withBody = {
  setting: "method",
  values: ["POST", "PUT", "PATCH", "DELETE"],
};

const input = z
  .object({
    method: z
      .enum(
        ["GET", "POST", "PUT", "PATCH", "DELETE"],
        "Choose a method, such as GET or POST",
      )
      .meta(
        shown({
          title: "Method",
          description: "The HTTP method to use for this request",
          field: {
            kind: "choice",
            names: {
              GET: "GET",
              POST: "POST",
              PUT: "PUT",
              PATCH: "PATCH",
              DELETE: "DELETE",
            },
          },
        }),
      ),
    url: z
      .string("Write the web address to call")
      .regex(
        /^https?:\/\/\S/i,
        "The web address must start with https:// or http://",
      )
      .meta(
        shown({
          title: "Endpoint URL",
          description:
            "Type a fixed URL, or insert references to previous nodes with the { } button.",
          field: {
            kind: "text",
            placeholder:
              "https://api.example.com/users/@<HTTP_REQUEST_1.body.id>@",
          },
        }),
      ),
    /**
     * Fields, which are always sent as correct JSON, or a text that is sent as it
     * is. A filled-in value can add fields to a JSON text, so write a text only
     * with values that the customer trusts.
     */
    body: z
      .json()
      .optional()
      .meta(
        shown({
          title: "Request Body",
          description:
            "JSON with values from previous nodes, inserted with the { } button.",
          field: {
            kind: "json",
            placeholder:
              '{\n  "userId": "@<HTTP_REQUEST_1.body.id>@",\n  "name": "@<HTTP_REQUEST_1.body.name>@"\n}',
            showWhen: withBody,
          },
        }),
      ),
    timeoutSeconds: z.coerce
      .number("The time limit must be a number of seconds")
      .min(1, "The time limit must be at least 1 second")
      .max(most, `The time limit can be at most ${most} seconds`)
      .default(limits.secondsPerWebRequest)
      .meta(
        shown({
          title: "Timeout (seconds)",
          description: `How long to wait for this API before giving up. Raise it for slow APIs. Max ${most}s.`,
          field: { kind: "number" },
        }),
      ),
    /** Added to the address, with special characters made safe. */
    query: z
      .record(z.string(), z.string())
      .default({})
      .meta(
        shown({
          title: "Query parameters",
          description: "Added to the end of the URL.",
          field: { kind: "name-and-value", group: "More options" },
        }),
      ),
    headers: z
      .record(z.string(), z.string())
      .default({})
      .meta(
        shown({
          title: "Headers",
          field: { kind: "name-and-value", group: "More options" },
        }),
      ),
    /**
     * Filled-in values are sent as text. The fields listed here are sent as
     * numbers instead, such as `amount` or `items.0.price`.
     */
    numberFields: z
      .array(
        z.string("Write the name of a field").meta(
          shown({
            title: "Field",
            field: { kind: "text", placeholder: "items.0.price" },
          }),
        ),
        "List the fields by name",
      )
      .default([])
      .meta(
        shown({
          title: "Send as numbers",
          description:
            "Values from previous nodes are sent as text. The fields of the body listed here are sent as numbers instead.",
          field: {
            kind: "list",
            itemName: "field",
            group: "More options",
            showWhen: withBody,
          },
        }),
      ),
  })
  .describe(
    "Configure settings for the HTTP Request node. If the app asks for a key or a password, choose a login for it below. Never type one into the settings, which are saved as plain text.",
  );
type Input = z.infer<typeof input>;

/** Calls any web address, once for each item. */
export default defineNode({
  type: "http-request",
  version: 1,
  name: "HTTP Request",
  description: "Makes an HTTP request",
  icon: "globe",
  // The web client adds it to the request, so this node never sees it.
  connection: { app: "web-login", optional: true },
  input,
  output: z.object({
    status: z.number().meta(shown({ title: "Status code" })),
    /** The names are in lower case. */
    headers: z
      .record(z.string(), z.string())
      .meta(shown({ title: "Response headers" })),
    /** Parsed when the answer is JSON, otherwise its text. */
    body: z.json().meta(shown({ title: "Response body" })),
  }),
  sideEffect: "write",
  // Reading a page twice is harmless.
  ifUnsure: ({ method }) => (method === "GET" ? "resend" : "ask"),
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
      if (onlyReads && error instanceof NoAnswerError) {
        throw new TemporaryError(error.message);
      }
      if (onlyReads && error instanceof AnswerTooLargeError) {
        throw new PermanentError(error.message);
      }
      throw error;
    });

  const { status, body } = answer;
  // A 408 says that it took too long, and not that nothing was done.
  if (status >= 500 || (status === 408 && !onlyReads)) {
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
