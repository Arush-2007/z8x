import { describe, expect, test } from "vitest";
import type { HttpClient, HttpRequest, Json } from "../contracts";
import {
  PermanentError,
  SignInExpiredError,
  TemporaryError,
} from "../node-format/errors";
import {
  type AppLogin,
  askForTokens,
  askWith,
  clientOf,
  findLogin,
  type KeyWay,
  loginHeader,
  logins,
  nameOfApp,
  openConnection,
  readAccount,
  readKey,
  WEB_LOGIN,
} from ".";

const app: AppLogin = {
  kind: "app",
  app: "made-up",
  name: "Made up",
  icon: "globe",
  description: "Only for tests",
  authorizeUrl: "https://made-up.test/authorize",
  tokenUrl: "https://made-up.test/token",
  scopes: ["me"],
  clientAuth: "basic",
  settings: { clientId: "MADE_UP_ID", clientSecret: "MADE_UP_SECRET" },
  account: { id: "id", name: "name" },
};
const client = { clientId: "us", clientSecret: "our:secret" };

/** An app that gives one answer, and remembers what it was asked. */
function answering(body: Json, status = 200) {
  const asked: HttpRequest[] = [];
  const http: HttpClient = {
    async send(request) {
      asked.push(request);
      return { status, headers: {}, body };
    },
  };
  return { http, asked };
}

describe("the list of logins", () => {
  test("names each app once, and each field of a key once", () => {
    const apps = logins.map(({ app }) => app);
    expect(new Set(apps).size).toBe(apps.length);
    for (const login of logins) {
      if (login.kind !== "key") continue;
      for (const { fields } of login.ways) {
        const names = fields.map(({ name }) => name);
        expect(names).not.toContain("kind");
        expect(new Set(names).size).toBe(names.length);
      }
    }
  });

  test("an app that is not in it keeps its own name", () => {
    expect(nameOfApp(WEB_LOGIN)).toBe("Web login");
    expect(nameOfApp("made-up")).toBe("made-up");
  });
});

describe("a login for any web address", () => {
  const login = findLogin(WEB_LOGIN);
  const ways = login?.kind === "key" ? login.ways : [];
  const way = (id: string) => ways.find((way) => way.id === id) as KeyWay;
  const header = (id: string, typed: Record<string, string>) => {
    const read = readKey(way(id), typed);
    if ("problems" in read) return read.problems;
    return loginHeader({ id: "1", app: WEB_LOGIN, secrets: read.secrets });
  };

  test("becomes one header", () => {
    expect(header("bearer", { token: "  abc \n" })).toMatchObject({
      name: "authorization",
      value: "Bearer abc",
    });
    expect(
      header("basic", { username: "asha", password: " ₹ 1 " }),
    ).toMatchObject({
      name: "authorization",
      value: `Basic ${Buffer.from("asha: ₹ 1 ").toString("base64")}`,
    });
    expect(header("header", { header: "X-Key", value: "abc" })).toMatchObject({
      name: "X-Key",
      value: "abc",
    });
  });

  test("refuses what could never work", () => {
    expect(header("bearer", {})).toEqual({ token: "Token is required" });
    expect(header("bearer", { token: "a\nb" })).toEqual({
      token: expect.stringContaining("line break"),
    });
    expect(header("bearer", { token: "a".repeat(8001) })).toEqual({
      token: "It can have at most 8000 characters",
    });
    expect(header("basic", { username: "a:b", password: "c" })).toEqual({
      username: "A user name cannot have a colon",
    });
    for (const name of [
      "Host",
      "a b",
      "Content-Length",
      "Expect",
      "upgrade",
      "Keep-Alive",
    ]) {
      expect(header("header", { header: name, value: "a" })).toEqual({
        header: "This cannot be the name of a header",
      });
    }
  });

  test("the login of an app is left to its node", () => {
    expect(
      loginHeader({ id: "1", app: "made-up", secrets: { token: "a" } }),
    ).toBeNull();
  });
});

test("a damaged secret is never quoted in the error", async () => {
  const sealed = { id: "1", app: "made-up", sealed: {} as never };
  for (const text of ["s3cret", '"s3cret"', "null"]) {
    const opening = openConnection({ open: async () => text }, "one", sealed);
    await expect(opening).rejects.toThrow(PermanentError);
    await expect(opening).rejects.toThrow(
      /^This connection is damaged. Connect it again.$/,
    );
  }
});

describe("whose account it is", () => {
  test("is read from an address that may hold the key", async () => {
    const { http, asked } = answering({ result: { id: 7, username: "bot" } });
    const source = {
      url: "https://made-up.test/bot@<token>@/me",
      headers: { "x-key": "@<token>@" },
      id: "result.id",
      name: "result.username",
    };
    expect(await readAccount(http, source, { token: "1:a/b" })).toEqual({
      id: "7",
      name: "bot",
    });
    expect(asked[0]).toMatchObject({
      url: "https://made-up.test/bot1:a%2Fb/me",
      headers: { "x-key": "1:a/b" },
    });
  });

  test("or from the answer with the tokens, and must be there", async () => {
    const { http, asked } = answering(null);
    const source = { id: "team.id", name: "team.name" };
    expect(await readAccount(http, source, {}, { team: { id: "T1" } })).toEqual(
      { id: "T1", name: "T1" },
    );
    expect(asked).toEqual([]);
    await expect(readAccount(http, source, {}, {})).rejects.toThrow(
      "did not name the account",
    );
  });

  test("a refused key differs from an app that is down", async () => {
    const source = { url: "https://made-up.test/me", id: "id", name: "name" };
    await expect(
      readAccount(answering({}, 403).http, source, {}),
    ).rejects.toThrow(PermanentError);
    await expect(
      readAccount(answering({}, 503).http, source, {}),
    ).rejects.toThrow(TemporaryError);
  });
});

describe("a key for an AI", () => {
  const login = findLogin("ai");
  const ways = login?.kind === "key" ? login.ways : [];

  test.each(ways.map((way) => [way.name, way] as const))(
    "%s: is tried with a header, and never in the address",
    async (_, { check, page }) => {
      if (!check) throw new Error("Nothing tries this key");
      const { http, asked } = answering({ data: [] });
      await askWith(http, check, { key: "s3cret" });
      expect(asked).toHaveLength(1);
      expect(asked[0]?.url).not.toContain("s3cret");
      expect(JSON.stringify(asked[0]?.headers)).toContain("s3cret");
      expect(page?.url).toMatch(/^https:/);
      await expect(
        askWith(answering({}, 401).http, check, { key: "wrong" }),
      ).rejects.toThrow(PermanentError);
    },
  );
});

describe("tokens", () => {
  const grant = { grant_type: "authorization_code", code: "c&d" };

  test("are asked for in the way that the app wants", async () => {
    const { http, asked } = answering({
      access_token: "a",
      refresh_token: "r",
      scope: "me, files:read",
      expires_in: 3600,
    });
    expect(await askForTokens(http, app, client, grant)).toMatchObject({
      secrets: { access_token: "a", refresh_token: "r" },
      scopes: ["me", "files:read"],
    });
    await askForTokens(
      http,
      { ...app, clientAuth: "body", sendsJson: true },
      client,
      grant,
    );
    expect(asked).toMatchObject([
      {
        url: app.tokenUrl,
        body: "grant_type=authorization_code&code=c%26d",
        headers: {
          authorization: `Basic ${Buffer.from("us:our:secret").toString("base64")}`,
        },
      },
      { body: { ...grant, client_id: "us", client_secret: "our:secret" } },
    ]);
  });

  test("a refusal means logging in again, and an outage does not", async () => {
    const failing = (body: Json, status: number) =>
      askForTokens(answering(body, status).http, app, client, grant);
    // Slack refuses with a 200.
    for (const [body, status] of [
      [{ error: "invalid_grant" }, 400],
      [{ ok: false, error: "token_revoked" }, 200],
    ] as const) {
      await expect(failing(body, status)).rejects.toThrow(SignInExpiredError);
    }
    await expect(failing({}, 502)).rejects.toThrow(TemporaryError);
    // Our own settings are wrong, which no customer can repair.
    await expect(failing({ error: "invalid_client" }, 401)).rejects.toThrow(
      PermanentError,
    );
  });

  test("need our own id and secret", () => {
    expect(clientOf(app, { MADE_UP_ID: "us" })).toBeNull();
    expect(clientOf(app, { MADE_UP_ID: "us", MADE_UP_SECRET: "s" })).toEqual({
      clientId: "us",
      clientSecret: "s",
    });
  });
});
