import type { HttpResponse } from "../contracts/http-client";
import type { JsonObject } from "../contracts/json";
import type {
  AnyNode,
  ItemsResult,
  RequestDescription,
  RunArgs,
} from "../node-format/define-node";
import { DEFAULT_AT_ONCE } from "../node-format/define-node";
import {
  failureOf,
  NoAnswerError,
  NodeError,
  PermanentError,
  TemporaryError,
} from "../node-format/errors";
import type { FailedItem, InputItem, OutputItem } from "../node-format/items";
import {
  type Reference,
  referencesIn,
  replaceReferences,
} from "../references/reference";
import { asText, fieldOf } from "../references/resolve";

type Item = InputItem<unknown, JsonObject>;

/** Sends a node that is described as one web request, once for each item. */
export function sendRequests(
  node: AnyNode,
  request: RequestDescription,
): (args: RunArgs<unknown, JsonObject>) => Promise<ItemsResult<JsonObject>> {
  const isWrite = node.sideEffect === "write";

  const send = async (item: Item, args: RunArgs<unknown, JsonObject>) => {
    const values = {
      input: item.input,
      connection: args.connection?.secrets ?? {},
      item: { key: item.key },
    };
    const response = await args.tools.http.send({
      method: request.method,
      url: fillInUrl(request.url, values),
      query: fillIn(request.query, values),
      headers: fillIn(request.headers, values),
      body: fillIn(request.body, values),
    });
    refuseFailure(response, isWrite);

    const result = node.output.safeParse(
      fillIn(request.result, { ...values, response }),
    );
    if (!result.success) {
      const message = "The app answered, but not in the way this step expects";
      // It did accept what a `write` sent, so sending it again is not safe.
      throw isWrite ? new NoAnswerError(message) : new PermanentError(message);
    }
    return item.output(result.data);
  };

  return async (args) => {
    const results: (OutputItem<JsonObject> | FailedItem)[] = [];
    // A `write` never gets more than `atOnce` items, so this only holds back reads.
    const atOnce = isWrite ? args.items.length : DEFAULT_AT_ONCE;
    for (let start = 0; start < args.items.length; start += atOnce) {
      const group = args.items.slice(start, start + atOnce);
      results.push(
        ...(await Promise.all(
          group.map((item) =>
            send(item, args).catch((error) => item.fail(asNodeError(error))),
          ),
        )),
      );
    }
    return { items: results };
  };
}

/** An answer that says the app did not do what it was asked. */
export const isRefusal = (status: number) =>
  status >= 400 && status < 500 && status !== 408;

/** The client has already turned 401, 429 and silence into errors. */
function refuseFailure({ status, body }: HttpResponse, isWrite: boolean) {
  if (status >= 200 && status < 300) return;
  const message = `The app answered with an error (${status}): ${asText(body).slice(0, 500)}`;
  if (status !== 408 && status < 500) throw new PermanentError(message);
  // After such an answer, nobody knows whether the app did what a `write` asked.
  throw isWrite ? new NoAnswerError(message) : new TemporaryError(message);
}

function asNodeError(error: unknown): NodeError {
  if (error instanceof NodeError) return error;
  const message = error instanceof Error ? error.message : String(error);
  return failureOf(error, "write").kind === "unknown"
    ? new NoAnswerError(message)
    : new PermanentError(message);
}

/** Fills in a value however deep. A text that is one reference keeps its type. */
function fillIn<Value>(value: Value, values: object): Value;
function fillIn(value: unknown, values: object): unknown {
  if (typeof value === "string") {
    const [only, ...others] = referencesIn(value);
    if (only && others.length === 0 && /^@<[^<>]*>@$/.test(value)) {
      return valueFor(only, values);
    }
    return replaceReferences(value, (reference) =>
      asText(valueFor(reference, values)),
    );
  }
  if (Array.isArray(value)) return value.map((inner) => fillIn(inner, values));
  if (value !== null && typeof value === "object") {
    return Object.fromEntries(
      Object.entries(value).map(([key, inner]) => [key, fillIn(inner, values)]),
    );
  }
  return value;
}

/**
 * A value inside an address is encoded, so that it cannot lead somewhere else.
 * Only one at the very start may be an address itself.
 */
function fillInUrl(url: string, values: object): string {
  let isFirst = url.startsWith("@<");
  return replaceReferences(url, (reference) => {
    const text = asText(valueFor(reference, values));
    const asItIs = isFirst;
    isFirst = false;
    return asItIs ? text : encodeURIComponent(text).replaceAll("%3A", ":");
  });
}

const valueFor = ({ stepId, path }: Reference, values: object) =>
  fieldOf(fieldOf(values, stepId), path);
