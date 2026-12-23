import { countSignInTry, triggerStore } from "@z8x/adapters/postgres";
import { limits } from "@z8x/core/limits";
import { expect, test } from "vitest";
import { address, password, signInTest } from "./sign-in-setup";

const { database, browser, signIn, signUp, linkTo, join } = signInTest();

const asha = "asha@example.com";
const { atMost, minutes } = limits.signInTries;

const guess = (email = asha) => signIn(email, browser(), "a wrong password");
async function guessOften(times: number, email = asha) {
  for (let at = 0; at < times; at += 1) {
    expect((await guess(email)).status).toBe(401);
  }
}
/** As after so many tries. Each real one takes a while, as a password is meant to. */
const setTries = (tries: number) =>
  database().signInTries.updateMany({ data: { tries } });
const makeOlder = (byMinutes: number) =>
  database().signInTries.updateMany({
    data: { since: new Date(Date.now() - byMinutes * 60_000) },
  });

test("after too many tries, even the right password waits", async () => {
  const person = await join(asha);
  await guessOften(atMost);
  const refused = await signIn(asha);
  expect(refused.status).toBe(429);
  expect(await refused.json()).toMatchObject({
    code: "TOO_MANY_TRIES",
    message: expect.stringContaining(`Wait ${minutes} minutes`),
  });
  // Whoever is signed in stays so, and nobody else is affected.
  expect(await person.visitor()).not.toBeNull();
  await guessOften(1, "ravi@example.com");

  await makeOlder(minutes - 1);
  expect((await signIn(asha)).status).toBe(429);
  await makeOlder(minutes + 1);
  expect((await signIn(asha)).status).toBe(200);
});

test("the tries of another round count again from the start", async () => {
  await join(asha);
  await guessOften(1);
  await setTries(atMost);
  expect((await guess()).status).toBe(429);
  await makeOlder(minutes + 1);
  await guessOften(1);
  expect(await database().signInTries.findFirst()).toMatchObject({ tries: 1 });
  await setTries(atMost);
  expect((await guess()).status).toBe(429);
});

test("other letters of the same address do not give more tries", async () => {
  await join(asha);
  await guessOften(1);
  await setTries(atMost - 1);
  await guessOften(1, "ASHA@Example.com");
  expect((await guess("Asha@example.com")).status).toBe(429);
});

test("tries at the same moment do not get past the limit", async () => {
  await join(asha);
  const answers = await Promise.all(
    Array.from({ length: atMost * 3 }, () => guess()),
  );
  const looked = answers.filter(({ status }) => status === 401);
  expect(looked).toHaveLength(atMost);
});

test("an address without an account gives the same answers", async () => {
  await join(asha);
  const answersFor = async (email: string) => {
    const answers: unknown[] = [];
    for (const tries of [1, atMost - 1, atMost]) {
      await setTries(tries);
      const answer = await guess(email);
      answers.push([answer.status, await answer.json()]);
    }
    return answers;
  };
  expect(await answersFor("nobody@example.com")).toEqual(
    await answersFor(asha),
  );
});

test("a sign-in that works starts the count again", async () => {
  await join(asha);
  await guessOften(1);
  await setTries(atMost - 1);
  expect((await signIn(asha)).status).toBe(200);
  expect(await database().signInTries.count()).toBe(0);
});

/** Chooses a new password through the link in an email, and returns the browser. */
async function choosePassword(newPassword: string, person = browser()) {
  await person.post("/request-password-reset", {
    email: asha,
    redirectTo: "/reset-password",
  });
  const opened = await person.open(await linkTo(asha));
  const place = new URL(opened.headers.get("location") ?? "", address);
  const token = place.searchParams.get("token");
  const answer = await person.post("/reset-password", { newPassword, token });
  expect(answer.status).toBe(200);
  return person;
}
/** As if strangers had used up the tries of the address. */
async function closeForStrangers() {
  await guess();
  await setTries(atMost);
  expect((await guess()).status).toBe(429);
}
const MARK = "__Secure-better-auth.known_browser";

test("a stranger cannot keep the person out after a new password", async () => {
  await join(asha);
  await closeForStrangers();
  const newPassword = "a new password";
  const person = await choosePassword(newPassword);
  await closeForStrangers();
  expect((await signIn(asha, person, newPassword)).status).toBe(200);
  // Nor is the sign-in open to others now.
  expect((await signIn(asha, browser(), newPassword)).status).toBe(429);
});

test("a stranger cannot close a browser that the person has used before", async () => {
  const person = await join(asha);
  await person.post("/sign-out", {});
  await closeForStrangers();
  expect((await signIn(asha, person, "a wrong one")).status).toBe(401);
  expect((await signIn(asha, person)).status).toBe(200);
});

test("a browser that was used before has a limit too, and only its own", async () => {
  const person = await join(asha);
  expect((await signIn(asha, person, "a wrong one")).status).toBe(401);
  await setTries(atMost);
  expect((await signIn(asha, person)).status).toBe(429);
  expect((await signIn(asha)).status).toBe(200);
});

test("the mark of a browser counts for one address, and only unchanged", async () => {
  const person = await join(asha);
  const mark = person.cookies.get(MARK) ?? "";
  expect(mark).toMatch(/^[0-9a-f-]{36}\.[0-9a-f]{64}$/);
  const ravi = await join("ravi@example.com");
  const [id = "", signature = ""] = mark.split(".");
  await closeForStrangers();
  const marks = [
    ravi.cookies.get(MARK) ?? "",
    `${crypto.randomUUID()}.${signature}`,
    `${id}.${"0".repeat(64)}`,
    `${id}.${"é".repeat(64)}`,
    `${id}.`,
    id,
    "",
  ];
  for (const changed of marks) {
    const stranger = browser();
    stranger.cookies.set(MARK, changed);
    expect((await signIn(asha, stranger)).status, changed).toBe(429);
  }
  const same = browser();
  same.cookies.set(MARK, mark);
  expect((await signIn(asha, same)).status).toBe(200);
});

test("a new password ends the marks from before, but not in the same browser", async () => {
  const old = await join(asha);
  const person = await join(asha);
  const newPassword = "a new password";
  const change = await person.post("/change-password", {
    currentPassword: password,
    newPassword,
    revokeOtherSessions: true,
  });
  expect(change.status).toBe(200);
  await closeForStrangers();
  expect((await signIn(asha, old, newPassword)).status).toBe(429);
  expect((await signIn(asha, person, newPassword)).status).toBe(200);
});

test("a wrong password gives no mark", async () => {
  await join(asha);
  const stranger = browser();
  await signIn(asha, stranger, "a wrong one");
  await signIn("nobody@example.com", stranger);
  expect(stranger.cookies.has(MARK)).toBe(false);
});

test("the right password of an address that is not confirmed still counts", async () => {
  await signUp(asha);
  expect((await signIn(asha)).status).toBe(403);
  await setTries(atMost - 1);
  expect((await signIn(asha)).status).toBe(403);
  expect((await signIn(asha)).status).toBe(429);
});

test("what was typed is not saved, and old tries are deleted", async () => {
  await guess("nobody@example.com");
  expect(JSON.stringify(await database().signInTries.findMany())).not.toContain(
    "nobody",
  );
  await makeOlder(minutes + 1);
  await countSignInTry(database(), asha, null);
  await triggerStore(database()).removeOld();
  expect(await database().signInTries.count()).toBe(1);
});
