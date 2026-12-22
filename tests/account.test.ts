import {
  endOtherSessions,
  endSession,
  readProfile,
  saveAccountEmail,
} from "@z8x/adapters/postgres";
import { limits } from "@z8x/core/limits";
import { expect, test, vi } from "vitest";
import { password, signInTest } from "./sign-in-setup";

const {
  database,
  browser,
  signUp,
  signIn,
  signInWithGoogle,
  emailsTo,
  linkTo,
  join,
} = signInTest();

const asha = "asha@example.com";
const statusOf = async (response: Promise<Response>) => (await response).status;
const locationOf = async (response: Promise<Response>) =>
  (await response).headers.get("location");
/** Opens a link for a new password, and chooses one. */
async function choosePassword(link: string, newPassword: string) {
  const person = browser();
  const page = new URL((await locationOf(person.open(link))) ?? "", link);
  const token = page.searchParams.get("token") ?? "";
  return statusOf(person.post("/reset-password", { newPassword, token }));
}
const forget = (email: string) =>
  browser().post("/request-password-reset", {
    email,
    redirectTo: "/reset-password",
  });
const confirmed = () =>
  database().user.count({ where: { emailVerified: true } });

test("nobody signs in before the address is confirmed", async () => {
  const person = browser();
  expect(await statusOf(signUp(asha, person))).toBe(200);
  expect(await person.visitor()).toBeNull();
  const refused = await signIn(asha, person);
  expect(refused.status).toBe(403);
  expect(await refused.json()).toMatchObject({ code: "EMAIL_NOT_VERIFIED" });
  // The try sent a new link.
  expect(await emailsTo(asha)).toHaveLength(2);

  expect(await locationOf(person.open(await linkTo(asha)))).toBe("/login");
  expect(await confirmed()).toBe(1);
  // Opening the link signs nobody in: someone else may have typed the address.
  expect(await person.visitor()).toBeNull();
  expect(await statusOf(signIn(asha, person))).toBe(200);
  expect((await person.visitor())?.user.email).toBe(asha);
});

test("a wrong password sends no link", async () => {
  await signUp(asha);
  expect(await statusOf(signIn(asha, browser(), "a wrong one"))).toBe(401);
  expect(await emailsTo(asha)).toHaveLength(1);
});

test("signing up twice looks the same, and tells only the owner of the address", async () => {
  await join(asha);
  const answers = await Promise.all(
    [asha, "ravi@example.com"].map(async (email) => {
      const response = await signUp(email);
      const { token, user } = (await response.json()) as {
        token: unknown;
        user: object;
      };
      return [response.status, token, Object.keys(user).sort()];
    }),
  );
  expect(answers[0]).toEqual(answers[1]);
  const [email] = await emailsTo(asha);
  expect(email?.subject).toContain("already have");
});

test("somebody else's sign-up does not keep the owner of the address out", async () => {
  // A stranger signed up with an address that is not theirs.
  await signUp(asha);
  const owner = browser();
  await owner.post("/sign-up/email", {
    name: asha,
    email: asha,
    password: "the owner's password",
  });
  const link = new URL(await linkTo(asha));
  expect(link.pathname).toContain("/reset-password/");
  const page = new URL(
    (await locationOf(owner.open(link.href))) ?? "",
    link.origin,
  );
  expect(page.pathname).toBe("/reset-password");
  const token = page.searchParams.get("token") ?? "";
  const newPassword = "the owner's password";
  expect(
    await statusOf(owner.post("/reset-password", { newPassword, token })),
  ).toBe(200);
  // The link proved whose address it is, and the stranger's password is gone.
  expect(await statusOf(signIn(asha, browser(), newPassword))).toBe(200);
  expect(await statusOf(signIn(asha))).toBe(401);
});

test("a new password signs every device out, and its link works once", async () => {
  const person = await join(asha);
  const other = browser();
  expect(
    await statusOf(
      other.post("/request-password-reset", {
        email: asha,
        redirectTo: "/reset-password",
      }),
    ),
  ).toBe(200);
  const place = await locationOf(other.open(await linkTo(asha)));
  const token = new URLSearchParams(place?.split("?")[1]).get("token") ?? "";
  const reset = (newPassword: string) =>
    other.post("/reset-password", { newPassword, token });
  expect(await statusOf(reset("short"))).toBe(400);
  expect(await statusOf(reset("a new password"))).toBe(200);
  expect(await person.visitor()).toBeNull();
  expect(await statusOf(signIn(asha))).toBe(401);
  expect(await statusOf(signIn(asha, person, "a new password"))).toBe(200);
  expect(await (await reset("yet another one")).json()).toMatchObject({
    code: "INVALID_TOKEN",
  });
});

test("asking for a new password does not tell who has an account", async () => {
  await join(asha);
  const answers = await Promise.all(
    [asha, "nobody@example.com"].map(async (email) => {
      const response = await browser().post("/request-password-reset", {
        email,
        redirectTo: "/reset-password",
      });
      return [response.status, await response.json()];
    }),
  );
  expect(answers[0]).toEqual(answers[1]);
  expect(await emailsTo("nobody@example.com")).toEqual([]);
});

test("links that are old or changed do nothing", async () => {
  await signUp(asha);
  const link = await linkTo(asha);
  const changed = await locationOf(
    browser().open(link.replace("token=", "token=x")),
  );
  expect(changed).toContain("error=INVALID_TOKEN");
  vi.useFakeTimers({ now: Date.now() + 61 * 60_000, toFake: ["Date"] });
  try {
    const late = await locationOf(browser().open(link));
    expect(late).toContain("error=TOKEN_EXPIRED");
  } finally {
    vi.useRealTimers();
  }
  expect(await confirmed()).toBe(0);
});

test("a new address counts once both addresses agree", async () => {
  const person = await join(asha);
  const newEmail = "new@example.com";
  const callbackURL = "/profile?newEmail=new%40example.com";
  expect(
    await statusOf(person.post("/change-email", { newEmail, callbackURL })),
  ).toBe(200);
  expect(await emailsTo(newEmail)).toEqual([]);
  expect((await emailsTo(asha))[0]?.text).toContain(newEmail);

  expect(await locationOf(person.open(await linkTo(asha)))).toBe(callbackURL);
  expect((await person.visitor())?.user.email).toBe(asha);
  expect(await locationOf(person.open(await linkTo(newEmail)))).toBe(
    callbackURL,
  );
  expect((await person.visitor())?.user.email).toBe(newEmail);
  expect(await confirmed()).toBe(1);
});

test("a changed password signs the other devices out", async () => {
  const person = await join(asha);
  const other = browser();
  await signIn(asha, other);
  const change = (currentPassword: string) =>
    person.post("/change-password", {
      currentPassword,
      newPassword: "a new password",
      revokeOtherSessions: true,
    });
  expect(await (await change("a wrong one")).json()).toMatchObject({
    code: "INVALID_PASSWORD",
  });
  expect(await other.visitor()).not.toBeNull();
  expect(await statusOf(change(password))).toBe(200);
  expect(await other.visitor()).toBeNull();
  expect(await person.visitor()).not.toBeNull();
});

test("nobody's inbox can be filled", async () => {
  const save = () =>
    saveAccountEmail(database(), {
      to: asha,
      subject: "Hello",
      text: "",
      html: "",
      sendBefore: new Date(Date.now() + 60_000),
    });
  for (let at = 0; at < limits.accountEmailsPerHour + 3; at += 1) await save();
  expect(await emailsTo(asha)).toHaveLength(limits.accountEmailsPerHour);
  await database().email.updateMany({
    data: { createdAt: new Date(Date.now() - 61 * 60_000) },
  });
  await save();
  expect(await emailsTo(asha)).toHaveLength(limits.accountEmailsPerHour + 1);
});

test("a person sees and ends only their own sessions", async () => {
  const first = await join(asha);
  const second = browser();
  await signIn(asha, second);
  const ravi = await join("ravi@example.com");
  const [mine, others, theirs] = await Promise.all(
    [first, second, ravi].map(async (person) => {
      const visitor = await person.visitor();
      if (!visitor) throw new Error("Nobody is signed in");
      return visitor;
    }),
  );
  if (!mine || !others || !theirs) throw new Error("Nobody is signed in");

  const profile = await readProfile(database(), mine.user.id);
  expect(profile).toMatchObject({ hasPassword: true });
  expect(profile.sessions.map(({ id }) => id)).toEqual(
    expect.arrayContaining([mine.sessionId, others.sessionId]),
  );
  expect(profile.sessions.map(({ id }) => id)).not.toContain(theirs.sessionId);
  // A token would let whoever reads it in.
  const tokens = await database().session.findMany({ select: { token: true } });
  for (const { token } of tokens) {
    expect(JSON.stringify(profile)).not.toContain(token);
  }

  const userId = mine.user.id;
  await endSession(database(), { userId, sessionId: theirs.sessionId });
  expect(await ravi.visitor()).not.toBeNull();
  await endOtherSessions(database(), { userId, keepId: mine.sessionId });
  expect(await second.visitor()).toBeNull();
  expect(await first.visitor()).not.toBeNull();
  expect(await ravi.visitor()).not.toBeNull();
  await endSession(database(), { userId, sessionId: mine.sessionId });
  expect(await first.visitor()).toBeNull();
});

test("a Google account whose address is not checked leaves nothing behind", async () => {
  const stranger = { isVerified: false, account: "stranger" };
  const first = await signInWithGoogle(asha, stranger);
  expect(first.location).toContain("/login?error=ADDRESS_NOT_CHECKED");
  expect(await database().user.count()).toBe(0);
  expect(await database().account.count()).toBe(0);

  // The owner signs up, and the stranger tries again.
  const owner = await join(asha);
  const again = await signInWithGoogle(asha, stranger);
  expect(await again.person.visitor()).toBeNull();
  expect(await owner.visitor()).not.toBeNull();
  expect(await database().account.count()).toBe(1);
});

test("Google is never added to an account that somebody else may have made", async () => {
  // A stranger signed up, and the owner of the address opened the link.
  await signUp(asha);
  await browser().open(await linkTo(asha));
  const { person, location } = await signInWithGoogle(asha);
  expect(location).toContain("/login?error=account_not_linked");
  expect(await person.visitor()).toBeNull();

  // The message says to choose a password, which ends the stranger's.
  await forget(asha);
  expect(await choosePassword(await linkTo(asha), "a new password")).toBe(200);
  expect(await statusOf(signIn(asha))).toBe(401);
});

test("signing up with somebody's address does not block their new password", async () => {
  await join(asha);
  for (let at = 0; at <= limits.accountEmailsPerHour; at += 1) {
    await signUp(asha);
  }
  await forget(asha);
  const link = await linkTo(asha);
  expect(link).toContain("/reset-password/");
  expect(await choosePassword(link, "a new password")).toBe(200);
});

test("one link for a new password ends the others", async () => {
  await join(asha);
  await forget(asha);
  const first = await linkTo(asha);
  await forget(asha);
  const second = await linkTo(asha);
  expect(await choosePassword(second, "a new password")).toBe(200);
  expect(await choosePassword(first, "another password")).toBe(400);
  expect(await statusOf(signIn(asha, browser(), "a new password"))).toBe(200);
});

test("a link in the old mailbox does nothing once the address has changed", async () => {
  const person = await join(asha);
  const newEmail = "new@example.com";
  await forget(asha);
  const old = await linkTo(asha);
  await person.post("/change-email", { newEmail, callbackURL: "/profile" });
  await person.open(await linkTo(asha));
  // Until then, the address is still the old one.
  expect(await locationOf(browser().open(old))).toContain("token=");
  await person.open(await linkTo(newEmail));
  expect(await choosePassword(old, "a new password")).toBe(400);
  expect(await statusOf(signIn(newEmail))).toBe(200);

  // Another name is no reason to end a link.
  await forget(newEmail);
  await person.post("/update-user", { name: "Asha" });
  expect(await choosePassword(await linkTo(newEmail), "a new password")).toBe(
    200,
  );
});

test("confirming the address does not end the link for a new password", async () => {
  await signUp(asha);
  const confirm = await linkTo(asha);
  await forget(asha);
  await browser().open(confirm);
  expect(await choosePassword(await linkTo(asha), "a new password")).toBe(200);
});

test("a session from before addresses had to be confirmed is over", async () => {
  const person = await join(asha);
  await database().user.updateMany({ data: { emailVerified: false } });
  expect(await person.visitor()).toBeNull();
  expect((await signIn(asha, person)).status).toBe(403);
  await person.open(await linkTo(asha));
  await signIn(asha, person);
  expect(await person.visitor()).not.toBeNull();
});
