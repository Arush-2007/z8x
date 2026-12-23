import { countSignInTry, triggerStore } from "@z8x/adapters/postgres";
import { limits } from "@z8x/core/limits";
import { expect, test } from "vitest";
import { address, signInTest } from "./sign-in-setup";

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

test("a new password lets the person in at once", async () => {
  await join(asha);
  await guessOften(1);
  await setTries(atMost);
  expect((await signIn(asha)).status).toBe(429);
  const person = browser();
  await person.post("/request-password-reset", {
    email: asha,
    redirectTo: "/reset-password",
  });
  const opened = await person.open(await linkTo(asha));
  const place = new URL(opened.headers.get("location") ?? "", address);
  const newPassword = "a new password";
  await person.post("/reset-password", {
    newPassword,
    token: place.searchParams.get("token"),
  });
  expect((await signIn(asha, person, newPassword)).status).toBe(200);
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
  await countSignInTry(database(), asha);
  await triggerStore(database()).removeOld();
  expect(await database().signInTries.count()).toBe(1);
});
