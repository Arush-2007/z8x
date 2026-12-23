import type { HttpClient } from "../contracts/http-client";
import type { Json } from "../contracts/json";
import {
  PermanentError,
  SignInExpiredError,
  TemporaryError,
} from "../node-format/errors";
import { fieldOf } from "../references/resolve";
import type { AppLogin } from "./logins";
import { basic } from "./web-login";

/** Our own id and secret at an app. */
export interface AppClient {
  clientId: string;
  clientSecret: string;
}

type Env = Record<string, string | undefined>;

/** Null while the platform has not been set up for this app. */
export function clientOf({ settings }: AppLogin, env: Env): AppClient | null {
  const clientId = env[settings.clientId];
  const clientSecret = env[settings.clientSecret];
  return clientId && clientSecret ? { clientId, clientSecret } : null;
}

/** What a page needs to open the app's own window for choosing a file. */
export interface BrowserClient {
  clientId: string;
  key: string;
}

/** Null for an app without such a window, or while it has not been set up. */
export function browserClientOf(
  login: AppLogin,
  env: Env,
): BrowserClient | null {
  const { browserKey } = login.settings;
  const key = browserKey && env[browserKey];
  const client = clientOf(login, env);
  return key && client ? { clientId: client.clientId, key } : null;
}

export interface Tokens {
  /** Under the names that a connection saves: `access_token`, `refresh_token`. */
  secrets: Record<string, string>;
  /** What the app allowed, or null when it does not say. */
  scopes: string[] | null;
  /** All of the app's answer. It may say whose account it is. */
  answer: Json;
}

/**
 * Short, because a renewal holds the lock of its connection meanwhile. Others
 * give up waiting for the lock after 8 seconds.
 */
const SECONDS = 6;

/**
 * Exchanges the answer of a login, or an older `refresh_token`, for new tokens.
 * Throws a `SignInExpiredError` when the app does not accept it any more.
 */
export async function askForTokens(
  http: HttpClient,
  login: AppLogin,
  { clientId, clientSecret }: AppClient,
  grant: Record<string, string>,
): Promise<Tokens> {
  const isBasic = login.clientAuth === "basic";
  const fields = isBasic
    ? grant
    : { ...grant, client_id: clientId, client_secret: clientSecret };
  const { status, body } = await http.send(
    {
      method: "POST",
      url: login.tokenUrl,
      headers: {
        accept: "application/json",
        ...(isBasic && { authorization: basic(clientId, clientSecret) }),
        ...(!login.sendsJson && {
          "content-type": "application/x-www-form-urlencoded",
        }),
      },
      body: login.sendsJson ? fields : new URLSearchParams(fields).toString(),
      timeoutMs: SECONDS * 1000,
    },
    null,
  );
  if (status >= 500 || status === 408) {
    throw new TemporaryError(`${login.name} answered ${status}`);
  }
  const access = fieldOf(body, "access_token");
  // Slack answers 200 and says in the text that it refuses.
  if (status >= 400 || typeof access !== "string" || access === "") {
    // About us and not about the person, who could not do anything about it.
    if (/client/i.test(String(fieldOf(body, "error")))) {
      throw new PermanentError(
        `${login.name} does not accept the settings of this platform`,
      );
    }
    throw new SignInExpiredError(`${login.name} did not accept the login`);
  }
  const refresh = fieldOf(body, "refresh_token");
  const scope = fieldOf(body, "scope");
  return {
    secrets: {
      access_token: access,
      ...(typeof refresh === "string" && refresh
        ? { refresh_token: refresh }
        : {}),
    },
    scopes:
      typeof scope === "string" && scope.trim()
        ? scope.trim().split(/[\s,]+/)
        : null,
    answer: body,
  };
}
