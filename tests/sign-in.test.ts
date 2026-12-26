import {
  ensureWorkspace,
  listWorkflows,
  readProfile,
} from "@z8x/adapters/postgres";
import { hashPassword } from "better-auth/crypto";
import pg from "pg";
import { expect, test, vi } from "vitest";
import { address, password, signInTest } from "./sign-in-setup";

const { database, browser, signUp, signIn, signInWithGoogle, linkTo, join } =
  signInTest();

test("signing up makes the person a workspace of their own", async () => {
  const asha = await join("asha@example.com");
  const ravi = await join("ravi@example.com");

  const [first, second] = [await asha.visitor(), await ravi.visitor()];
  expect(first).toMatchObject({
    user: { email: "asha@example.com" },
    workspace: { name: "Automation Hub" },
  });
  expect(second?.user.email).toBe("ravi@example.com");
  expect(first?.workspace.id).not.toBe(second?.workspace.id);
  expect(await database().member.count()).toBe(2);
});

test("signing up begins a trial of 14 days, with Google too", async () => {
  const before = Date.now();
  const asha = await (await join("asha@example.com")).visitor();
  const { person } = await signInWithGoogle("ravi@example.com");
  const ravi = await person.visitor();
  const inDays = (date?: Date | null) =>
    ((date?.getTime() ?? 0) - before) / 86_400_000;
  for (const workspace of [asha?.workspace, ravi?.workspace]) {
    expect(workspace?.plan).toBe("trial");
    expect(inDays(workspace?.paidUntil)).toBeGreaterThanOrEqual(14);
    expect(inDays(workspace?.paidUntil)).toBeLessThan(14.01);
  }
  const saved = await database().workspace.findMany();
  expect(saved.map(({ plan }) => plan)).toEqual(["trial", "trial"]);
  expect(saved.every(({ paidUntil }) => paidUntil !== null)).toBe(true);
});

test("the password is not saved as it was typed", async () => {
  await signUp("asha@example.com");
  const [account] = await database().account.findMany();
  expect(account?.password).toMatch(/^\$argon2id\$v=19\$m=65536,t=3,p=1\$/);
  expect(JSON.stringify(account)).not.toContain(password);
});

test("a password that was saved with scrypt still signs in", async () => {
  await join("asha@example.com");
  await database().account.updateMany({
    data: { password: await hashPassword(password) },
  });
  const wrong = await signIn("asha@example.com", browser(), "a wrong password");
  expect(wrong.status).toBe(401);
  expect((await signIn("asha@example.com")).status).toBe(200);
});

test("a cookie that was changed, or a session that ended, is nobody", async () => {
  const asha = await join("asha@example.com");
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
  const asha = await join("asha@example.com");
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
  await asha.open(await linkTo("asha@example.com"));
  await signIn("asha@example.com", asha);
  // Two pages that open at the same moment make one workspace.
  const seen = await Promise.all(Array.from({ length: 5 }, asha.visitor));
  expect(new Set(seen.map((visitor) => visitor?.workspace.id)).size).toBe(1);
  expect(seen[0]?.workspace.name).toBe("Automation Hub");
  expect(await database().workspace.count()).toBe(1);
});

test("a person who has a workspace keeps it", async () => {
  await join("asha@example.com");
  const user = await database().user.findFirstOrThrow();
  const [workspace] = await database().workspace.findMany();
  // Asking again must not begin another trial.
  expect(await ensureWorkspace(database(), user.id)).toEqual({
    id: workspace?.id,
    name: workspace?.name,
    plan: "trial",
    paidUntil: workspace?.paidUntil,
  });
  expect(await database().workspace.count()).toBe(1);
});

test("finding out who asks takes one query", async () => {
  const asha = await join("asha@example.com");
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
    await join(`person${at}@example.com`, person);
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
      isClosed: false,
      search: "",
      page: 1,
      pageSize: 5,
    });
    expect(workflows.map(({ name }) => name)).toEqual([`Of person ${at}`]);
  }
});

test("only the listed addresses may sign up, and old accounts still sign in", async () => {
  await join("old@example.com");
  vi.stubEnv("SIGN_UP_EMAILS", "asha@example.com, ravi@example.com");
  expect((await signUp("Asha@Example.com")).status).toBe(200);

  const refused = await signUp("eve@example.com");
  expect(refused.status).toBe(422);
  expect(await refused.json()).toMatchObject({
    message: expect.stringContaining("not invited yet"),
  });
  expect(
    await database().user.count({ where: { email: "eve@example.com" } }),
  ).toBe(0);

  expect((await signIn("old@example.com")).status).toBe(200);
});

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

test("a person who uses Google can add a password", async () => {
  const email = "asha@example.com";
  const { person } = await signInWithGoogle(email);
  const userId = (await person.visitor())?.user.id ?? "";
  expect(await readProfile(database(), userId)).toMatchObject({
    hasPassword: false,
  });
  await person.post("/request-password-reset", {
    email,
    redirectTo: "/reset-password",
  });
  const opened = await person.open(await linkTo(email));
  const place = new URL(opened.headers.get("location") ?? "", address);
  await person.post("/reset-password", {
    newPassword: password,
    token: place.searchParams.get("token"),
  });
  expect(await readProfile(database(), userId)).toMatchObject({
    hasPassword: true,
  });
  expect((await signIn(email)).status).toBe(200);
});
