import type { HttpClient } from "../contracts/http-client";
import type { Json } from "../contracts/json";
import { PermanentError, TemporaryError } from "../node-format/errors";
import { replaceReferences } from "../references/reference";
import { asText, fieldOf } from "../references/resolve";
import type { AccountSource } from "./logins";

/** Whose account it is, in the app's own words. */
export interface Account {
  id: string;
  name: string;
}

const SECONDS = 10;

/**
 * Asks the app whose account these secrets open. Throws a `PermanentError` when
 * the app does not accept them.
 *
 * `answer` is what the app sent together with the tokens. It is read when the
 * source names no address of its own.
 */
export async function readAccount(
  http: HttpClient,
  { url, headers = {}, id, name }: AccountSource,
  secrets: Record<string, string>,
  answer: Json = null,
): Promise<Account> {
  let body = answer;
  if (url) {
    const fill = (text: string, encode = (value: string) => value) =>
      replaceReferences(text, ({ stepId }) => encode(secrets[stepId] ?? ""));
    const response = await http.send(
      {
        method: "GET",
        // Telegram has its key in the address, and wants its colon as it is.
        url: fill(url, (value) =>
          encodeURIComponent(value).replaceAll("%3A", ":"),
        ),
        headers: Object.fromEntries(
          Object.entries(headers).map(([key, value]) => [key, fill(value)]),
        ),
        timeoutMs: SECONDS * 1000,
      },
      null,
    );
    if (response.status >= 500) {
      throw new TemporaryError(`The app answered ${response.status}`);
    }
    if (response.status < 200 || response.status >= 300) {
      throw new PermanentError(`The app answered ${response.status}`);
    }
    body = response.body;
  }
  const accountId = asText(fieldOf(body, id));
  if (!accountId) throw new PermanentError("The app did not name the account");
  return { id: accountId, name: asText(fieldOf(body, name)) || accountId };
}
