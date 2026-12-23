import { createHash } from "node:crypto";
import { limits } from "@z8x/core/limits";
import type { Database } from "./client";
import { Prisma } from "./generated/client";

const { atMost, minutes } = limits.signInTries;

/** Tries that began before this no longer count. */
export const triesForgotten = Prisma.sql`(
  now() - ${minutes}::int * interval '1 minute')`;

/** Better Auth finds an account by the address in small letters. */
const fingerprint = (email: string, browser: string | null) =>
  createHash("sha256")
    .update(JSON.stringify([email.toLowerCase(), browser]))
    .digest("hex");

/**
 * Counts one more try to sign in to this address, before the password is looked
 * at. So of many tries at the same moment, no more than the limit get through.
 * False when there were too many already.
 *
 * @param browser one that the person has used before. Its tries are counted on
 * their own, so that the tries of strangers never keep the person out
 */
export async function countSignInTry(
  database: Database,
  email: string,
  browser: string | null,
): Promise<boolean> {
  const counted = await database.$executeRaw`
    INSERT INTO sign_in_tries AS t (address)
    VALUES (${fingerprint(email, browser)})
    ON CONFLICT (address) DO UPDATE SET
      tries = CASE WHEN t.since < ${triesForgotten} THEN 1 ELSE t.tries + 1 END,
      since = CASE WHEN t.since < ${triesForgotten} THEN now() ELSE t.since END
    WHERE t.tries < ${atMost} OR t.since < ${triesForgotten}`;
  return counted > 0;
}

/** After the person has shown that the account is theirs. */
export async function forgetSignInTries(
  database: Database,
  email: string,
  browser: string | null,
): Promise<void> {
  await database.signInTries.deleteMany({
    where: { address: fingerprint(email, browser) },
  });
}

/** The password of an account, as it is saved. Null if it has none. */
export async function readSavedPassword(
  database: Database,
  email: string,
): Promise<string | null> {
  const account = await database.account.findFirst({
    where: { user: { email: email.toLowerCase() }, password: { not: null } },
    select: { password: true },
  });
  return account?.password ?? null;
}
