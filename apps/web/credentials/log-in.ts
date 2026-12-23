import { createHash, randomBytes } from "node:crypto";
import { listLogins, saveLogin } from "@z8x/adapters/postgres";
import {
  type AppLogin,
  askForTokens,
  clientOf,
  findLogin,
  readAccount,
} from "@z8x/core/connections";
import { NodeError, PermanentError } from "@z8x/core/node-format";
import { LONGEST_NAME } from "../workflows/names";
import type { LoginAnswer } from "./login-answers";
import { sealSecrets } from "./seal";
import type { LoginTools } from "./tools";

/** Only the two addresses of a login get its cookie. */
const PATH = "/connections";
/** Register `<BETTER_AUTH_URL>/connections/callback` at every app. */
const CALLBACK = `${PATH}/callback`;
const SECONDS = 60 * 60;
const COOKIE = "login_";
/** More would make the browser's requests too large for the server. */
const MOST_AT_ONCE = 5;

/** What the cookie remembers while the person is at the app. */
interface Started {
  app: string;
  workspaceId: string;
  /** Proves that the one who comes back is the one who left (PKCE). */
  verifier: string;
  scopes: string[];
  /** Null for the Credentials page. */
  returnTo: { workflowId: string; stepId: string } | null;
}

/** What the page is told in its address, once the person is back. */
type Answer = { connection: string; missing?: string } | { login: LoginAnswer };

const random = () => randomBytes(32).toString("base64url");

/**
 * Sends the person to the app, to log in and to allow what we ask. One address
 * does it for every app.
 */
export async function startLogin(
  tools: LoginTools,
  workspaceId: string,
  request: Request,
): Promise<Response> {
  const asked = new URL(request.url).searchParams;
  const returnTo = placeIn(asked);
  const login = findLogin(asked.get("app") ?? "", tools.logins);
  const client = login?.kind === "app" ? clientOf(login, tools.env) : null;
  if (login?.kind !== "app" || !client) {
    return goBack(tools, returnTo, { login: "not-available" });
  }
  const scopes = await scopesFor(tools, workspaceId, login, asked);

  const state = random();
  const verifier = random();
  const address = new URL(login.authorizeUrl);
  for (const [name, value] of Object.entries({
    response_type: "code",
    client_id: client.clientId,
    redirect_uri: callbackAt(tools),
    ...(scopes.length > 0 && {
      scope: scopes.join(login.scopeSeparator ?? " "),
    }),
    state,
    code_challenge: createHash("sha256").update(verifier).digest("base64url"),
    code_challenge_method: "S256",
    ...login.authorizeWith,
  })) {
    address.searchParams.set(name, value);
  }

  const started: Started = {
    app: login.app,
    workspaceId,
    verifier,
    scopes,
    returnTo,
  };
  const others = [...cookiesOf(request).keys()];
  return redirect(address.href, [
    cookie(
      tools,
      state,
      Buffer.from(JSON.stringify(started)).toString("base64url"),
    ),
    ...(others.length >= MOST_AT_ONCE
      ? others.map((state) => cookie(tools, state, null))
      : []),
  ]);
}

/**
 * Takes the person back from the app. It gets the tokens once, seals them and
 * forgets them. `state` must be the one of a login that this browser started, or
 * somebody could connect their own account to another person's workflows.
 */
export async function receiveLogin(
  tools: LoginTools,
  workspaceId: string,
  request: Request,
): Promise<Response> {
  const given = new URL(request.url).searchParams;
  const state = given.get("state") ?? "";
  const started = startedIn(cookiesOf(request).get(state));
  if (!started) return goBack(tools, null, { login: "expired" });
  const back = (answer: Answer) =>
    goBack(tools, started.returnTo, answer, [cookie(tools, state, null)]);
  // They signed in here as somebody else in the meantime.
  if (started.workspaceId !== workspaceId) return back({ login: "expired" });

  const login = findLogin(started.app, tools.logins);
  const client = login?.kind === "app" ? clientOf(login, tools.env) : null;
  if (login?.kind !== "app" || !client) return back({ login: "not-available" });
  const error = given.get("error");
  const code = given.get("code");
  if (error === "access_denied") return back({ login: "refused" });
  if (error || !code) {
    log(login, `it answered ${String(error).slice(0, 100)}`);
    return back({ login: "failed" });
  }

  let isIncomplete = false;
  try {
    const { secrets, scopes, answer } = await askForTokens(
      tools.http,
      login,
      client,
      {
        grant_type: "authorization_code",
        code,
        redirect_uri: callbackAt(tools),
        code_verifier: started.verifier,
      },
    );
    // Google lets people leave out any of what we ask.
    isIncomplete = login.scopes.some(
      (scope) => scopes?.includes(scope) === false,
    );
    const account = await readAccount(
      tools.http,
      login.account,
      secrets,
      answer,
    );
    const sealed = await sealSecrets(tools, workspaceId, secrets);
    if ("problem" in sealed) {
      log(login, sealed.problem);
      return back({ login: "not-saved" });
    }
    const { id } = await saveLogin(tools.database, {
      workspaceId,
      app: login.app,
      name: account.name.slice(0, LONGEST_NAME),
      account,
      // An app that does not say what was allowed has allowed all of it.
      scopes: scopes ?? started.scopes,
      sealed,
    });
    // The account may have allowed it before, and workflows may need it.
    const missing = scopes
      ? started.scopes.filter((scope) => !scopes.includes(scope))
      : [];
    return back({
      connection: id,
      ...(missing.length > 0 && { missing: missing.join(" ") }),
    });
  } catch (error) {
    if (!(error instanceof NodeError)) throw error;
    log(login, error.message);
    const isRefusal =
      error instanceof PermanentError || error.name === "SignInExpiredError";
    if (!isRefusal) return back({ login: "not-reached" });
    return back({ login: isIncomplete ? "incomplete" : "failed" });
  }
}

/** Never the address or an answer of the app: those hold codes and tokens. */
const log = ({ name }: AppLogin, why: string) =>
  console.error(`Logging in at ${name} failed: ${why}`);

/**
 * What the step needs. The Credentials page asks for no more than every login
 * needs, so nobody has to allow what only some steps do. What the workspace has
 * been allowed already is asked again, because an app may replace the old
 * permissions, and other workflows would lose theirs.
 */
async function scopesFor(
  { database, nodes }: LoginTools,
  workspaceId: string,
  login: AppLogin,
  asked: URLSearchParams,
): Promise<string[]> {
  const { app } = login;
  const node = nodes.find(
    asked.get("type") ?? "",
    Number(asked.get("version")),
  );
  const needed = node?.connection?.app === app ? node.connection.scopes : [];
  const saved = await listLogins(database, { workspaceId, app });
  return [
    ...new Set([
      ...login.scopes,
      ...(needed ?? []),
      ...saved.flatMap(({ scopes }) => scopes),
    ]),
  ];
}

const isUuid = (text: string) =>
  /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(text);

/** Only ids, and never an address, so that nobody can send people elsewhere. */
function placeIn(asked: URLSearchParams): Started["returnTo"] {
  const workflowId = asked.get("workflow") ?? "";
  const stepId = asked.get("step") ?? "";
  return isUuid(workflowId) && stepId.length > 0 && stepId.length <= 200
    ? { workflowId, stepId }
    : null;
}

const ownAddress = ({ env }: LoginTools) => {
  if (!env.BETTER_AUTH_URL) throw new Error("BETTER_AUTH_URL is not set");
  return env.BETTER_AUTH_URL;
};

const callbackAt = (tools: LoginTools) =>
  new URL(CALLBACK, ownAddress(tools)).href;

function goBack(
  tools: LoginTools,
  place: Started["returnTo"],
  answer: Answer,
  cookies: string[] = [],
): Response {
  const address = new URL(
    place ? `/workflows/${place.workflowId}` : "/credentials",
    ownAddress(tools),
  );
  if (place) address.searchParams.set("step", place.stepId);
  for (const [name, value] of Object.entries(answer)) {
    address.searchParams.set(name, value);
  }
  return redirect(address.href, cookies);
}

function redirect(location: string, cookies: string[]): Response {
  const headers = new Headers({
    location,
    "cache-control": "no-store",
    // The address of the callback holds a code.
    "referrer-policy": "no-referrer",
  });
  for (const cookie of cookies) headers.append("set-cookie", cookie);
  return new Response(null, { status: 303, headers });
}

/** One cookie for each login, so that two tabs do not disturb each other. */
function cookie(tools: LoginTools, state: string, value: string | null) {
  const isSecure = ownAddress(tools).startsWith("https:");
  return [
    `${COOKIE}${state}=${value ?? ""}`,
    `Path=${PATH}`,
    `Max-Age=${value === null ? 0 : SECONDS}`,
    "HttpOnly",
    // The app sends the person back with a link, which `Strict` would not allow.
    "SameSite=Lax",
    ...(isSecure ? ["Secure"] : []),
  ].join("; ");
}

/** The logins that this browser has started, by their `state`. */
function cookiesOf(request: Request): Map<string, string> {
  const sent = (request.headers.get("cookie") ?? "").split(/; */);
  return new Map(
    sent.flatMap((each) => {
      const [, state, value] = each.match(/^login_([\w-]{43})=(.*)$/) ?? [];
      return state && value ? [[state, value]] : [];
    }),
  );
}

function startedIn(value: string | undefined): Started | null {
  if (!value) return null;
  try {
    const started: Started = JSON.parse(
      Buffer.from(value, "base64url").toString(),
    );
    const { workflowId = "", stepId = "" } = started.returnTo ?? {};
    // Whoever sits at the browser can change a cookie.
    const returnTo = placeIn(
      new URLSearchParams({ workflow: workflowId, step: stepId }),
    );
    return { ...started, returnTo };
  } catch {
    return null;
  }
}
