import type { JsonObject } from "@z8x/core/contracts";
import { limits } from "@z8x/core/limits";
import {
  AnswerTooLargeError,
  BusyError,
  defineNode,
  failureOf,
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
            "Type a fixed URL, or insert references to previous nodes with the button “+ Field”.",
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
            "JSON with values from previous nodes, inserted with the button “+ Field”.",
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
    goOnIfFailed: z
      .boolean()
      .default(false)
      .meta(
        shown({
          title: "Go on when a request fails",
          description:
            "The step then has two ways out, Answered and Failed. Use it to note or count what failed. A request that may have arrived still asks you, and a refused login still pauses the run. A request that goes on by Failed is not tried again in this run.",
          field: { kind: "yes-no", group: "More options" },
        }),
      ),
  })
  .describe(
    "Configure settings for the HTTP Request node. If the app asks for a key or a password, choose a login for it below. Never type one into the settings, which are saved as plain text.",
  );
type Input = z.infer<typeof input>;

const ANSWERED = "answered";
const FAILED = "failed";

/** One way out without a name, unless the step has a way for what failed. */
const waysOut = ({ goOnIfFailed }: JsonObject): Record<string, string> =>
  goOnIfFailed === true ? { [ANSWERED]: "Answered", [FAILED]: "Failed" } : {};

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
    /** 0 when no answer came. The body is then the reason. */
    status: z.number().meta(shown({ title: "Status code" })),
    /** The names are in lower case. */
    headers: z
      .record(z.string(), z.string())
      .meta(shown({ title: "Response headers" })),
    /** Parsed when the answer is JSON, otherwise its text. */
    body: z.json().meta(shown({ title: "Response body" })),
  }),
  dashboard: {
    about: "Request",
    lines: [
      {
        label: "Failed",
        text: "{setting.method} {url}",
        when: { status: "failed" },
      },
      {
        label: "No answer",
        text: "{setting.method} {url} gave no answer",
        when: { kept: "status", is: "0" },
      },
      {
        label: "{status}",
        text: "{setting.method} {url} answered {status}",
      },
      { label: "Answered", text: "Request answered" },
    ],
    output: { status: "value" },
    settings: { url: "address" },
    failedWay: { branch: FAILED, reason: ["status", "body"] },
    numbers: [
      { count: "done", one: "request answered", many: "requests answered" },
    ],
  },
  sideEffect: "write",
  // Reading a page twice is harmless.
  ifUnsure: ({ method }) => (method === "GET" ? "resend" : "ask"),
  branches: (settings) => Object.keys(waysOut(settings)),
  branchNames: waysOut,
  run: async ({ items, connection, tools }) => ({
    items: await Promise.all(
      items.map(async (item) => {
        const { goOnIfFailed } = item.input;
        const { problem, ...answer } = await send(item.input, tools.http);
        if (!problem) {
          return item.output(answer, goOnIfFailed ? { branch: ANSWERED } : {});
        }
        const isCertain =
          isRefusal(problem) ||
          (problem instanceof BusyError &&
            item.input.method === "GET" &&
            connection === null);
        return goOnIfFailed && isCertain
          ? item.output(answer, { branch: FAILED })
          : // The others may have been sent, so one failure must not fail them.
            item.fail(problem);
      }),
    ),
  }),
});

/**
 * Whether the app has surely not done it. In doubt a person must look, and a login
 * that ended is renewed. An app that is busy is asked again later, except for a
 * page that is only read: the next run reads it again, and nobody waits for it.
 * With a login, being busy may also be our own limit, which says nothing of the app.
 */
const isRefusal = (problem: NodeError) =>
  ["permanent", "temporary"].includes(failureOf(problem, "write").kind);

/** What the step gives, and why it is a failure if it is one. */
async function send(settings: Input, http: NodeTools["http"]) {
  try {
    const { status, body, headers } = await answerTo(settings, http);
    // Cookies are sign-ins, and a step's output is shown in the run's history.
    const { "set-cookie": _cookies, ...others } = headers;
    const problem = problemWith(status, body, settings.method === "GET");
    return { status, headers: others, body, problem };
  } catch (error) {
    if (!(error instanceof NodeError)) throw error;
    const status = error instanceof BusyError ? 429 : 0;
    return { status, headers: {}, body: error.message, problem: error };
  }
}

async function answerTo(settings: Input, http: NodeTools["http"]) {
  const { method, url, query, timeoutSeconds } = settings;
  const onlyReads = method === "GET";
  return http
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
}

function problemWith(
  status: number,
  body: unknown,
  onlyReads: boolean,
): NodeError | null {
  // A 408 says that it took too long, and not that nothing was done.
  if (status >= 500 || (status === 408 && !onlyReads)) {
    const message = `The app answered with the error ${status}${quote(body)}`;
    return onlyReads
      ? new TemporaryError(message)
      : new NoAnswerError(`${message}. It may have done what was asked`);
  }
  return status < 200 || status >= 300
    ? new PermanentError(
        `The app refused this with the answer ${status}${quote(body)}`,
      )
    : null;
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
