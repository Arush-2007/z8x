import { createHmac, randomUUID, timingSafeEqual } from "node:crypto";
import { readSavedPassword } from "@z8x/adapters/postgres";
import { database, setting } from "../database";

/**
 * A browser in which the person has signed in, or chosen a new password through
 * the link in an email, keeps a mark. A stranger can use up the tries of an
 * address, but not the ones of such a browser.
 *
 * The mark is signed for one address and its password. So it says nothing about
 * another address, and a new password ends all marks from before.
 */
export async function newMark(email: string): Promise<string | null> {
  const id = randomUUID();
  const signature = await sign(id, email);
  return signature && `${id}.${signature}`;
}

/** The browser that the mark names, or null if it is not a mark of this address. */
export async function readMark(
  mark: string | null | undefined,
  email: string,
): Promise<string | null> {
  const [id, signature] = mark?.split(".") ?? [];
  if (!id || !signature) return null;
  const right = await sign(id, email);
  if (!right) return null;
  // Compared as bytes: a letter such as "é" has two, and the lengths must be equal.
  const [given, wanted] = [Buffer.from(signature), Buffer.from(right)];
  const isRight =
    given.length === wanted.length && timingSafeEqual(given, wanted);
  return isRight ? id : null;
}

async function sign(id: string, email: string): Promise<string | null> {
  const password = await readSavedPassword(database(), email);
  if (!password) return null;
  return createHmac("sha256", setting("BETTER_AUTH_SECRET"))
    .update(
      JSON.stringify(["known-browser", id, email.toLowerCase(), password]),
    )
    .digest("hex");
}
