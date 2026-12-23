import { createHash, randomBytes } from "node:crypto";
import { createServer } from "node:http";
import type { AddressInfo } from "node:net";
import { createHttpClient } from "@z8x/adapters/http";
import { sealerFor } from "@z8x/adapters/keys";
import { listLogins } from "@z8x/adapters/postgres";
import {
  type AppLogin,
  findLogin,
  type KeyLogin,
  logins,
} from "@z8x/core/connections";
import type { HttpRequest, JsonObject } from "@z8x/core/contracts";
import { defineNode, nodeList, z } from "@z8x/core/node-format";
import { nodes as realNodes } from "@z8x/nodes";
import { afterAll, beforeAll, beforeEach, expect, test, vi } from "vitest";
import { receiveLogin, startLogin } from "../apps/web/credentials/log-in";
import { saveKey } from "../apps/web/credentials/save-key";
import { shownLogins } from "../apps/web/credentials/shown-logins";
import type { LoginTools } from "../apps/web/credentials/tools";
import { keyVaultFor } from "../packages/adapters/keys/vault";
import { testDatabase } from "./database";
import { makeWorkspace } from "./trigger-setup";

const database = testDatabase();
const WORKFLOW = "11111111-2222-4333-8444-555555555555";
const OURS = "https://app.example.com";
const FILES = "https://www.googleapis.com/auth/drive.file";
const keys = { LOCAL_MASTER_KEY: randomBytes(32).toString("hex") };

const usingApp = (type: string, app: string, scopes?: string[]) =>
  defineNode({
    type,
    version: 1,
    name: type,
    description: "Only for tests",
    icon: "circle",
    connection: { app, scopes },
    input: z.object({}),
    output: z.object({}),
    sideEffect: "none",
    run: ({ items }) => ({ items: items.map((item) => item.output({})) }),
  });

/** An app that nobody has heard of: people log in there, and it takes keys. */
const app = {
  person: { id: "u1", email: "asha@example.test" },
  /** What people allow there. Null when the app does not say. */
  scope: null as string | null,
  tokenStatus: 200,
  meStatus: 200,
  /** What it says besides, such as that the key may not ask this. */
  meError: "",
  asked: [] as URLSearchParams[],
  given: 0,
};
const server = createServer(async (request, response) => {
  let body = "";
  for await (const chunk of request) body += chunk;
  const answer = (status: number, json: object) => {
    response.writeHead(status, { "content-type": "application/json" });
    response.end(JSON.stringify(json));
  };
  if (request.url === "/token") {
    app.asked.push(new URLSearchParams(body));
    return app.tokenStatus === 200
      ? answer(200, {
          access_token: `s3cret-${++app.given}`,
          refresh_token: "s3cret-again",
          ...(app.scope !== null && { scope: app.scope }),
        })
      : answer(app.tokenStatus, { error: "invalid_grant" });
  }
  const isKnown = request.headers.authorization?.startsWith("Bearer s3cret");
  return isKnown
    ? answer(app.meStatus, { ...app.person, error: { message: app.meError } })
    : answer(401, {});
});

let tools: LoginTools;
let workspaceId: string;
beforeAll(async () => {
  await new Promise<void>((done) => server.listen(0, "127.0.0.1", done));
  const at = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  const account = { url: `${at}/me`, id: "id", name: "email" };
  const madeUp: AppLogin = {
    kind: "app",
    app: "made-up",
    name: "Made up",
    icon: "globe",
    description: "Only for tests",
    authorizeUrl: "https://made-up.test/authorize?tenant=all",
    tokenUrl: `${at}/token`,
    scopes: ["me"],
    clientAuth: "body",
    authorizeWith: { access_type: "offline" },
    settings: { clientId: "MADE_UP_ID", clientSecret: "MADE_UP_SECRET" },
    account: {
      ...account,
      headers: { authorization: "Bearer @<access_token>@" },
    },
  };
  const withKey: KeyLogin = {
    kind: "key",
    app: "with-key",
    name: "With key",
    icon: "globe",
    description: "Only for tests",
    page: { url: "https://made-up.test/keys", how: "Make a key there." },
    ways: [
      {
        id: "key",
        name: "Key",
        fields: [{ name: "token", title: "Key", isSecret: true }],
      },
    ],
    account: { ...account, headers: { authorization: "Bearer @<token>@" } },
  };
  // Two companies behind one app, which do not say whose key it is.
  const severalKeys: KeyLogin = {
    kind: "key",
    app: "several",
    name: "Several",
    icon: "globe",
    description: "Only for tests",
    ways: ["One", "Two"].map((name) => ({
      id: name.toLowerCase(),
      name,
      fields: [{ name: "token", title: "Key", isSecret: true }],
      page: { url: `https://${name}.test/keys`, how: `Ask ${name}.` },
      check: {
        url: `${at}/me`,
        headers: { authorization: "Bearer @<token>@" },
        limited: "You have insufficient permissions",
      },
    })),
  };
  tools = {
    database: database(),
    sealer: sealerFor(keys),
    http: createHttpClient({ allowedAddresses: ["127.0.0.1"], log() {} }),
    logins: [
      madeUp,
      withKey,
      severalKeys,
      { ...madeUp, app: "unused", name: "Unused" },
    ],
    nodes: nodeList({
      reads: usingApp("reads", "made-up", ["read"]),
      writes: usingApp("writes", "made-up", ["write"]),
      keyed: usingApp("keyed", "with-key"),
      several: usingApp("several", "several"),
    }),
    env: {
      BETTER_AUTH_URL: OURS,
      MADE_UP_ID: "us",
      MADE_UP_SECRET: "our-secret",
    },
  };
});
afterAll(() => {
  server.closeAllConnections();
  server.close();
});
beforeEach(async () => {
  Object.assign(app, {
    person: { id: "u1", email: "asha@example.test" },
    scope: null,
    tokenStatus: 200,
    meStatus: 200,
    meError: "",
    asked: [],
  });
  workspaceId = await makeWorkspace(database());
  vi.spyOn(console, "error").mockImplementation(() => {});
});

const fromStep = (type = "reads") => ({
  app: "made-up",
  workflow: WORKFLOW,
  step: "step 1",
  type,
  version: "1",
});

/** What the browser does: it keeps cookies, and follows one address. */
async function start(query: Record<string, string>, cookies = "") {
  const answer = await startLogin(
    tools,
    workspaceId,
    new Request(`${OURS}/connections/start?${new URLSearchParams(query)}`, {
      headers: { cookie: cookies },
    }),
  );
  const to = new URL(answer.headers.get("location") ?? "");
  const set = answer.headers.getSetCookie();
  return {
    status: answer.status,
    to,
    set,
    cookie: set[0]?.split(";")[0] ?? "",
    state: to.searchParams.get("state") ?? "",
  };
}

async function comeBack(
  query: Record<string, string>,
  { cookie = "", as = workspaceId } = {},
) {
  const answer = await receiveLogin(
    tools,
    as,
    new Request(`${OURS}/connections/callback?${new URLSearchParams(query)}`, {
      headers: { cookie: `theme=dark; ${cookie}` },
    }),
  );
  return {
    to: answer.headers.get("location"),
    set: answer.headers.getSetCookie(),
  };
}

const saved = () => listLogins(database(), { workspaceId });
const stepAt = (rest: string) =>
  `${OURS}/workflows/${WORKFLOW}?step=step+1&${rest}`;

test("a person logs in at an app and comes back to the same step", async () => {
  const { status, to, set, cookie, state } = await start(fromStep());
  expect(status).toBe(303);
  expect(to.origin + to.pathname).toBe("https://made-up.test/authorize");
  const query = Object.fromEntries(to.searchParams);
  expect(query).toEqual({
    tenant: "all",
    response_type: "code",
    client_id: "us",
    redirect_uri: `${OURS}/connections/callback`,
    // What every login needs, and what this step needs. Not what others do.
    scope: "me read",
    state: expect.stringMatching(/^[\w-]{43}$/),
    code_challenge: expect.stringMatching(/^[\w-]{43}$/),
    code_challenge_method: "S256",
    access_type: "offline",
  });
  expect(set).toEqual([
    expect.stringMatching(
      /; Path=\/connections; Max-Age=3600; HttpOnly; SameSite=Lax; Secure$/,
    ),
  ]);
  expect(to.href).not.toContain("our-secret");

  const back = await comeBack({ code: "c0de", state }, { cookie });
  const [login] = await saved();
  expect(login).toMatchObject({
    app: "made-up",
    name: "asha@example.test",
    accountName: "asha@example.test",
    scopes: ["me", "read"],
  });
  expect(back.to).toBe(stepAt(`connection=${login?.id}`));
  // The cookie works once.
  expect(back.set).toEqual([expect.stringMatching(/^login_.+=; .*Max-Age=0;/)]);

  const [asked] = app.asked;
  expect(Object.fromEntries(asked ?? [])).toEqual({
    grant_type: "authorization_code",
    code: "c0de",
    redirect_uri: `${OURS}/connections/callback`,
    code_verifier: expect.any(String),
    client_id: "us",
    client_secret: "our-secret",
  });
  const verifier = asked?.get("code_verifier") ?? "";
  expect(createHash("sha256").update(verifier).digest("base64url")).toBe(
    query.code_challenge,
  );

  // Only the worker can read what was saved.
  const row = await database().connection.findFirstOrThrow({
    where: { workspaceId },
  });
  expect(Buffer.from(row.encryptedData).toString()).not.toContain("s3cret");
  const text = await keyVaultFor(keys).open(workspaceId, row);
  expect(JSON.parse(text)).toEqual({
    access_token: `s3cret-${app.given}`,
    refresh_token: "s3cret-again",
  });
});

test("a wrong, missing or foreign state connects nothing", async () => {
  const { cookie, state } = await start(fromStep());
  const expired = `${OURS}/credentials?login=expired`;
  const other = (await start(fromStep())).state;
  for (const [query, options] of [
    [{ code: "c", state: other }, { cookie }],
    [{ code: "c" }, { cookie }],
    [{ code: "c", state }, {}],
    [{ code: "c", state }, { cookie: `login_${state}=nonsense` }],
  ] as const) {
    expect((await comeBack({ ...query }, options)).to).toBe(expired);
  }
  // The person signed in here as somebody else in the meantime.
  const as = await makeWorkspace(database());
  expect((await comeBack({ code: "c", state }, { cookie, as })).to).toBe(
    stepAt("login=expired"),
  );
  expect(app.asked).toEqual([]);
  expect(await saved()).toEqual([]);
  expect(await listLogins(database(), { workspaceId: as })).toEqual([]);
});

test("each way of failing leads back with a reason, and saves nothing", async () => {
  const outcomeOf = async (query: Record<string, string>) => {
    const { cookie, state } = await start(fromStep());
    return (await comeBack({ ...query, state }, { cookie })).to;
  };
  expect(await outcomeOf({ error: "access_denied" })).toBe(
    stepAt("login=refused"),
  );
  expect(await outcomeOf({ error: "server_error" })).toBe(
    stepAt("login=failed"),
  );
  expect(await outcomeOf({})).toBe(stepAt("login=failed"));
  app.tokenStatus = 400;
  expect(await outcomeOf({ code: "used" })).toBe(stepAt("login=failed"));
  app.tokenStatus = 503;
  expect(await outcomeOf({ code: "c" })).toBe(stepAt("login=not-reached"));
  app.tokenStatus = 200;
  app.meStatus = 403;
  expect(await outcomeOf({ code: "c" })).toBe(stepAt("login=failed"));
  app.meStatus = 200;
  const { sealer } = tools;
  tools.sealer = null;
  expect(await outcomeOf({ code: "c" })).toBe(stepAt("login=not-saved"));
  tools.sealer = sealer;
  expect(await saved()).toEqual([]);
  expect(JSON.stringify(vi.mocked(console.error).mock.calls)).not.toContain(
    "s3cret",
  );
});

test("the same account is renewed, and another one is added", async () => {
  const connect = async (query: Record<string, string>) => {
    const { cookie, state, to } = await start(query);
    const back = await comeBack({ code: "c", state }, { cookie });
    return { to: back.to, scope: to.searchParams.get("scope") };
  };
  const first = await connect(fromStep("reads"));
  // What was allowed before is asked again, or the first step would lose it.
  const again = await connect(fromStep("writes"));
  expect(again.scope).toBe("me write read");
  expect(again.to).toBe(first.to);
  expect(await saved()).toHaveLength(1);

  app.person = { id: "u2", email: "ben@example.test" };
  const other = await connect({ app: "made-up" });
  expect(other.scope).toBe("me write read");
  expect(other.to).toMatch(
    /^https:\/\/app\.example\.com\/credentials\?connection=/,
  );
  expect((await saved()).map(({ name }) => name)).toEqual([
    "asha@example.test",
    "ben@example.test",
  ]);
});

test("the Credentials page asks only for what every login needs", async () => {
  const { to } = await start({ app: "made-up" });
  expect(to.searchParams.get("scope")).toBe("me");
});

test("leaving out what every login needs is told apart from a failure", async () => {
  const outcome = async () => {
    const { cookie, state } = await start(fromStep());
    return (await comeBack({ code: "c", state }, { cookie })).to;
  };
  app.scope = "read";
  app.meStatus = 403;
  expect(await outcome()).toBe(stepAt("login=incomplete"));
  app.scope = "me read";
  expect(await outcome()).toBe(stepAt("login=failed"));
  expect(await saved()).toEqual([]);
});

test("a permission that the person takes away is missing afterwards, and named", async () => {
  app.scope = "me";
  const { cookie, state } = await start(fromStep());
  const { to } = await comeBack({ code: "c", state }, { cookie });
  expect(to).toMatch(/&connection=[0-9a-f-]{36}&missing=read$/);
  expect((await saved())[0]?.scopes).toEqual(["me"]);
});

test("an app that is not set up is not available", async () => {
  const { MADE_UP_SECRET, ...env } = tools.env;
  const full = tools.env;
  tools.env = env;
  expect((await start(fromStep())).to.href).toBe(stepAt("login=not-available"));
  expect(shownLogins(tools)).toMatchObject([
    { app: "made-up", isAvailable: false },
    { app: "with-key", isAvailable: true },
    { app: "several", isAvailable: true },
  ]);
  tools.env = full;
  expect((await start({ app: "nothing" })).to.href).toBe(
    `${OURS}/credentials?login=not-available`,
  );
  // An app that no node uses is not offered, and nothing about it is secret.
  const shown = JSON.stringify(shownLogins(tools));
  expect(shown).not.toContain("Unused");
  expect(shown).not.toMatch(/MADE_UP|"account/);
});

test("nobody is ever sent to an address from outside", async () => {
  for (const workflow of ["//evil.test", "../../evil", ""]) {
    const { cookie, state } = await start({ ...fromStep(), workflow });
    const { to } = await comeBack(
      { error: "access_denied", state },
      { cookie },
    );
    expect(to).toBe(`${OURS}/credentials?login=refused`);
  }
  // Also not by somebody who changes the cookie.
  const { state } = await start(fromStep());
  const forged = Buffer.from(
    JSON.stringify({
      app: "made-up",
      workspaceId,
      verifier: "",
      scopes: [],
      returnTo: { workflowId: "/evil.test", stepId: "1" },
    }),
  ).toString("base64url");
  const { to } = await comeBack(
    { error: "access_denied", state },
    { cookie: `login_${state}=${forged}` },
  );
  expect(to).toBe(`${OURS}/credentials?login=refused`);
});

test("logins that were never finished do not fill the browser", async () => {
  const cookies: string[] = [];
  for (let at = 0; at < 5; at++) {
    cookies.push((await start(fromStep())).cookie);
  }
  const { set } = await start(fromStep(), cookies.join("; "));
  expect(set).toHaveLength(6);
  expect(set.filter((each) => each.includes("Max-Age=0"))).toHaveLength(5);
});

test("a pasted key is tried first, and its app names it", async () => {
  const paste = (token: string, connectionId?: string) =>
    saveKey(tools, workspaceId, {
      app: "with-key",
      way: "key",
      typed: { token },
      connectionId,
    });
  expect(await paste("wrong")).toEqual({
    problem: "With key did not accept this key. Check it and try again.",
  });
  app.meStatus = 500;
  expect(await paste("s3cret-key")).toEqual({
    problem: expect.stringContaining("could not be reached"),
  });
  app.meStatus = 200;
  expect(await saved()).toEqual([]);

  const first = await paste(" s3cret-key ");
  expect(await saved()).toMatchObject([{ name: "asha@example.test" }]);
  expect(await paste("s3cret-newer")).toEqual(first);

  const id = "id" in first ? first.id : "";
  app.person = { id: "u2", email: "ben@example.test" };
  expect(await paste("s3cret-of-ben", id)).toEqual({
    problem: expect.stringContaining("another account, ben@example.test"),
  });
  const row = await database().connection.findUniqueOrThrow({ where: { id } });
  expect(await keyVaultFor(keys).open(workspaceId, row)).toBe(
    '{"kind":"key","token":"s3cret-newer"}',
  );
});

test("a key is also tried when its app does not name it", async () => {
  const shown = shownLogins(tools).find(({ app }) => app === "several");
  expect(shown?.hasOwnName).toBe(false);
  expect(shown?.ways.map(({ page }) => page?.how)).toEqual([
    "Ask One.",
    "Ask Two.",
  ]);

  const paste = (token: string, name?: string) =>
    saveKey(tools, workspaceId, {
      app: "several",
      way: "two",
      typed: { token },
      name,
    });
  expect(await paste("s3cret")).toEqual({
    problems: { name: "Name is required" },
  });
  expect(await paste("wrong", "Mine")).toEqual({
    problem: "Two did not accept this key. Check it and try again.",
  });
  app.meStatus = 500;
  expect(await paste("s3cret", "Mine")).toEqual({
    problem: expect.stringContaining("Two could not be reached"),
  });
  expect(await saved()).toEqual([]);

  app.meStatus = 200;
  expect(await paste("s3cret", "Mine")).toEqual({ id: expect.any(String) });
  expect(await saved()).toMatchObject([{ name: "Mine", accountName: null }]);

  // It works, and may only not ask what tries it. Apps say that in two ways.
  app.meError = "You have insufficient permissions. Missing scopes: read";
  for (const status of [401, 403]) {
    app.meStatus = status;
    expect(await paste("s3cret", "Limited")).toEqual({
      id: expect.any(String),
    });
  }
  app.meError = "Suspended";
  expect(await paste("s3cret", "Mine")).toEqual({
    problem: expect.stringContaining("did not accept this key"),
  });
});

test("whatever else a browser sends as a key is refused", async () => {
  const refused = { problem: "This kind of login does not exist." };
  for (const sent of [
    {},
    { app: "made-up", way: "key" },
    { app: "with-key", way: "nothing" },
    { app: "unused", way: "key" },
  ]) {
    expect(await saveKey(tools, workspaceId, sent)).toEqual(refused);
  }
  const key = { app: "with-key", way: "key" };
  for (const typed of [undefined, null, "s3cret", { token: "" }]) {
    expect(await saveKey(tools, workspaceId, { ...key, typed })).toEqual({
      problems: { token: "Key is required" },
    });
  }
  expect(
    await saveKey(tools, workspaceId, {
      ...key,
      typed: { token: "s3cret" },
      connectionId: "../1",
    }),
  ).toEqual({
    problem: "This login was not found. Someone may have deleted it.",
  });
  expect(await saved()).toEqual([]);
});

test("only a step that sends emails asks Google for that", async () => {
  const google = findLogin("google");
  if (!google) throw new Error("Google is not in the list");
  const others = tools;
  tools = {
    ...tools,
    logins: [google],
    nodes: realNodes,
    env: { ...tools.env, GOOGLE_CLIENT_ID: "7-us", GOOGLE_CLIENT_SECRET: "x" },
  };
  try {
    const askedBy = async (query: Record<string, string>) =>
      (await start({ ...query, app: "google" })).to.searchParams.get("scope");
    expect(await askedBy({})).toBe(FILES);
    expect(await askedBy(fromStep("google-sheets-add"))).toBe(FILES);
    expect(await askedBy(fromStep("gmail-send"))).toBe(
      `${FILES} https://www.googleapis.com/auth/gmail.send`,
    );
  } finally {
    tools = others;
  }
});

test("Google gives a login that lasts, for chosen files only, once for each account", async () => {
  const google = findLogin("google");
  if (!google) throw new Error("Google is not in the list");
  const asked: HttpRequest[] = [];
  let person = { permissionId: "p1", emailAddress: "asha@gmail.test" };
  const http: LoginTools["http"] = {
    async send(request) {
      asked.push(request);
      const body: JsonObject = request.url.startsWith(
        "https://oauth2.googleapis.com/",
      )
        ? {
            access_token: "s3cret-access",
            refresh_token: "s3cret-refresh",
            scope: FILES,
          }
        : { user: person };
      return { status: 200, headers: {}, body };
    },
  };
  const others = tools;
  tools = {
    ...tools,
    http,
    logins: [google],
    nodes: realNodes,
    env: { ...tools.env, GOOGLE_CLIENT_ID: "7-us", GOOGLE_CLIENT_SECRET: "x" },
  };
  try {
    const connect = async () => {
      const step = { ...fromStep("google-sheets-add"), app: "google" };
      const { to, cookie, state } = await start(step);
      const back = await comeBack({ code: "c", state }, { cookie });
      return { asked: Object.fromEntries(to.searchParams), to: back.to };
    };
    const first = await connect();
    expect(first.asked).toMatchObject({
      scope: FILES,
      access_type: "offline",
      prompt: "consent",
    });
    expect(asked[1]?.headers).toEqual({
      Authorization: "Bearer s3cret-access",
    });
    const [login] = await saved();
    expect(login).toMatchObject({
      app: "google",
      name: "asha@gmail.test",
      scopes: [FILES],
    });
    expect(first.to).toBe(stepAt(`connection=${login?.id}`));
    const row = await database().connection.findFirstOrThrow({
      where: { workspaceId },
    });
    // The worker renews with these names.
    expect(JSON.parse(await keyVaultFor(keys).open(workspaceId, row))).toEqual({
      access_token: "s3cret-access",
      refresh_token: "s3cret-refresh",
    });

    expect((await connect()).to).toBe(first.to);
    person = { permissionId: "p2", emailAddress: "ben@gmail.test" };
    expect((await connect()).to).not.toBe(first.to);
    expect(await saved()).toHaveLength(2);
  } finally {
    tools = others;
  }
});

test("a page gets Google's id and the key for its window, and no secret", () => {
  const shown = (env: Record<string, string>) =>
    shownLogins({ logins, nodes: realNodes, env }).find(
      ({ app }) => app === "google",
    );
  const env = { GOOGLE_CLIENT_ID: "7-us", GOOGLE_CLIENT_SECRET: "our-secret" };
  expect(shown(env)).toMatchObject({ isAvailable: true, browser: null });
  const complete = shown({ ...env, GOOGLE_PICKER_KEY: "key" });
  expect(complete?.browser).toEqual({ clientId: "7-us", key: "key" });
  expect(JSON.stringify(complete)).not.toContain("our-secret");
  expect(shown({ GOOGLE_PICKER_KEY: "key" })?.browser).toBeNull();
});
