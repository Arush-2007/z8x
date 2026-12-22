import {
  ensureWorkspace,
  listWorkflows,
  readVisitor,
} from "@z8x/adapters/postgres";
import pg from "pg";
import { beforeAll, beforeEach, expect, test, vi } from "vitest";
import * as route from "../apps/web/app/api/auth/[...all]/route";
import { auth } from "../apps/web/auth/better-auth";
import { testDatabase } from "./database";

const database = testDatabase();
const address = "https://app.example.com";

beforeAll(async () => {
  const [row] = await database().$queryRaw<{ name: string }[]>`
    SELECT current_database() AS name`;
  const url = new URL(
    process.env.TEST_DATABASE_URL ??
      "postgresql://z8x:z8x@localhost:5432/postgres",
  );
  url.pathname = row?.name ?? "";
  // The web app reads these the first time it is called.
  vi.stubEnv("DATABASE_URL", url.href);
  vi.stubEnv("BETTER_AUTH_URL", address);
  vi.stubEnv("BETTER_AUTH_SECRET", "s".repeat(32));
  vi.stubEnv("GOOGLE_CLIENT_ID", "google-id");
  vi.stubEnv("GOOGLE_CLIENT_SECRET", "google-secret");
  vi.stubEnv("GITHUB_CLIENT_ID", "");
  vi.stubEnv("GITHUB_CLIENT_SECRET", "");
});
beforeEach(async () => {
  vi.stubEnv("SIGN_UP_EMAILS", "*");
  await database().user.deleteMany();
  await database().workspace.deleteMany();
});

/** Sends what a browser sends, and keeps the cookies like one. */
function browser() {
  const cookies = new Map<string, string>();
  const headers = () => ({
    origin: address,
    "content-type": "application/json",
    cookie: [...cookies].map(([name, value]) => `${name}=${value}`).join("; "),
  });
  const keep = (response: Response) => {
    for (const line of response.headers.getSetCookie()) {
      const [, name = "", value = ""] = line.match(/^([^=]+)=([^;]*)/) ?? [];
      cookies.set(name, value);
    }
    return response;
  };
  return {
    cookies,
    post: async (path: string, body: object) =>
      keep(
        await route.POST(
          new Request(`${address}/api/auth${path}`, {
            method: "POST",
            headers: headers(),
            body: JSON.stringify(body),
          }),
        ),
      ),
    open: async (url: string) =>
      keep(await route.GET(new Request(url, { headers: headers() }))),
    /** What `requireWorkspace` does for a page. */
    async visitor() {
      const token = await auth().api.readSessionToken({
        headers: new Headers(headers()),
      });
      return token ? readVisitor(database(), token) : null;
    },
  };
}

const password = "a long password";
const signUp = (email: string, by = browser()) =>
  by.post("/sign-up/email", { name: email, email, password });

test("signing up makes the person a workspace of their own", async () => {
  const asha = browser();
  const ravi = browser();
  expect((await signUp("asha@example.com", asha)).status).toBe(200);
  expect((await signUp("ravi@example.com", ravi)).status).toBe(200);

  const [first, second] = [await asha.visitor(), await ravi.visitor()];
  expect(first).toMatchObject({
    user: { email: "asha@example.com" },
    workspace: { name: "Automation Hub" },
  });
  expect(second?.user.email).toBe("ravi@example.com");
  expect(first?.workspace.id).not.toBe(second?.workspace.id);
  expect(await database().member.count()).toBe(2);
});

test("the password is not saved as it was typed", async () => {
  await signUp("asha@example.com");
  const [account] = await database().account.findMany();
  expect(account?.password).toBeTruthy();
  expect(JSON.stringify(account)).not.toContain(password);
});

test("a cookie that was changed, or a session that ended, is nobody", async () => {
  const asha = browser();
  await signUp("asha@example.com", asha);
  const [[name = "", value = ""] = []] = [...asha.cookies].filter(([key]) =>
    key.includes("session_token"),
  );
  expect(name).toBe("__Secure-better-auth.session_token");
  expect(await asha.visitor()).not.toBeNull();

  asha.cookies.set(name, `x${value}`);
  expect(await asha.visitor()).toBeNull();
  asha.cookies.set(name, value);
  await database().session.updateMany({
    data: { expiresAt: new Date(Date.now() - 1_000) },
  });
  expect(await asha.visitor()).toBeNull();
});

test("signing out ends the session in the database too", async () => {
  const asha = browser();
  await signUp("asha@example.com", asha);
  const stolen = browser();
  for (const [name, value] of asha.cookies) stolen.cookies.set(name, value);
  expect((await asha.post("/sign-out", {})).status).toBe(200);
  expect(await stolen.visitor()).toBeNull();
  expect(await database().session.count()).toBe(0);
});

test("a wrong password and an unknown address get the same answer", async () => {
  await signUp("asha@example.com");
  const answers = await Promise.all(
    ["asha@example.com", "nobody@example.com"].map(async (email) => {
      const response = await browser().post("/sign-in/email", {
        email,
        password: "a wrong password",
      });
      return [response.status, await response.json()];
    }),
  );
  expect(answers[0]?.[0]).toBe(401);
  expect(answers[0]).toEqual(answers[1]);
});

test("a workspace that could not be made at sign-up is made at the next sign-in", async () => {
  const errors = vi.spyOn(console, "error").mockImplementation(() => {});
  await database().$executeRaw`ALTER TABLE workspaces RENAME TO hidden`;
  try {
    expect((await signUp("asha@example.com")).status).toBe(200);
  } finally {
    await database().$executeRaw`ALTER TABLE hidden RENAME TO workspaces`;
    errors.mockRestore();
  }
  expect(await database().workspace.count()).toBe(0);

  const asha = browser();
  await asha.post("/sign-in/email", { email: "asha@example.com", password });
  // Two pages that open at the same moment make one workspace.
  const seen = await Promise.all(Array.from({ length: 5 }, asha.visitor));
  expect(new Set(seen.map((visitor) => visitor?.workspace.id)).size).toBe(1);
  expect(seen[0]?.workspace.name).toBe("Automation Hub");
  expect(await database().workspace.count()).toBe(1);
});

test("a person who has a workspace keeps it", async () => {
  await signUp("asha@example.com");
  const user = await database().user.findFirstOrThrow();
  const [workspace] = await database().workspace.findMany();
  expect(await ensureWorkspace(database(), user.id)).toMatchObject({
    id: workspace?.id,
  });
  expect(await database().workspace.count()).toBe(1);
});

test("finding out who asks takes one query", async () => {
  const asha = browser();
  await signUp("asha@example.com", asha);
  await asha.visitor();
  const query = vi.spyOn(pg.Client.prototype, "query");
  try {
    expect(await asha.visitor()).not.toBeNull();
    expect(query).toHaveBeenCalledTimes(1);
    query.mockClear();
    // Without a cookie there is nothing to look for.
    expect(await browser().visitor()).toBeNull();
    expect(query).not.toHaveBeenCalled();
  } finally {
    query.mockRestore();
  }
});

test("each person's list holds only their own workflows", async () => {
  const people = [browser(), browser()];
  for (const [at, person] of people.entries()) {
    await signUp(`person${at}@example.com`, person);
    const visitor = await person.visitor();
    await database().workflow.create({
      data: {
        workspaceId: visitor?.workspace.id ?? "",
        name: `Of person ${at}`,
        draft: {},
      },
    });
  }
  for (const [at, person] of people.entries()) {
    const visitor = await person.visitor();
    const { workflows } = await listWorkflows(database(), {
      workspaceId: visitor?.workspace.id ?? "",
      search: "",
      page: 1,
      pageSize: 5,
    });
    expect(workflows.map(({ name }) => name)).toEqual([`Of person ${at}`]);
  }
});

test("only the listed addresses may sign up, and old accounts still sign in", async () => {
  await signUp("old@example.com");
  vi.stubEnv("SIGN_UP_EMAILS", "asha@example.com, ravi@example.com");
  expect((await signUp("Asha@Example.com")).status).toBe(200);

  const refused = await signUp("eve@example.com");
  expect(refused.status).toBe(403);
  expect(await refused.json()).toMatchObject({
    message: expect.stringContaining("not invited yet"),
  });
  expect(
    await database().user.count({ where: { email: "eve@example.com" } }),
  ).toBe(0);

  const old = await browser().post("/sign-in/email", {
    email: "old@example.com",
    password,
  });
  expect(old.status).toBe(200);
});

/** Goes through the sign-in with Google, with Google's answers made up here. */
async function signInWithGoogle(email: string) {
  const person = browser();
  const start = await person.post("/sign-in/social", {
    provider: "google",
    callbackURL: "/workflows",
  });
  const google = new URL(((await start.json()) as { url: string }).url);
  const token = (part: object) =>
    Buffer.from(JSON.stringify(part)).toString("base64url");
  const now = Math.floor(Date.now() / 1000);
  const idToken = [
    token({ alg: "none" }),
    token({
      iss: "https://accounts.google.com",
      aud: "google-id",
      sub: `google-${email}`,
      email,
      email_verified: true,
      name: "Asha",
      iat: now,
      exp: now + 600,
    }),
    "signature",
  ].join(".");
  vi.stubGlobal("fetch", async () =>
    Response.json({
      access_token: "google-access-token",
      id_token: idToken,
      token_type: "Bearer",
      expires_in: 3600,
    }),
  );
  try {
    const back = new URL(`${address}/api/auth/callback/google`);
    back.searchParams.set("code", "code");
    back.searchParams.set("state", google.searchParams.get("state") ?? "");
    const response = await person.open(back.href);
    return { person, google, location: response.headers.get("location") };
  } finally {
    vi.unstubAllGlobals();
  }
}

test("Google is asked for the name and email only, and makes a workspace too", async () => {
  const { person, google, location } =
    await signInWithGoogle("asha@example.com");
  expect(google.searchParams.get("scope")?.split(" ").sort()).toEqual([
    "email",
    "openid",
    "profile",
  ]);
  expect(location).toBe("/workflows");
  expect(await person.visitor()).toMatchObject({
    user: { name: "Asha", email: "asha@example.com" },
    workspace: { name: "Automation Hub" },
  });
  const [account] = await database().account.findMany();
  expect(account?.accessToken).toBeTruthy();
  expect(JSON.stringify(account)).not.toContain("google-access-token");
});

test("the list of addresses holds for Google too", async () => {
  vi.stubEnv("SIGN_UP_EMAILS", "ravi@example.com");
  const { location } = await signInWithGoogle("asha@example.com");
  expect(location).toContain("/login?error=SIGN_UP_NOT_ALLOWED");
  expect(await database().user.count()).toBe(0);
});

test("Google does not open an account that has a password", async () => {
  await signUp("asha@example.com");
  const { person, location } = await signInWithGoogle("asha@example.com");
  expect(location).toContain("/login?error=account_not_linked");
  expect(await person.visitor()).toBeNull();
});
