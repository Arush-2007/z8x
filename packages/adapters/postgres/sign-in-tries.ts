import { createHash } from "node:crypto";
import { limits } from "@z8x/core/limits";
import type { Database } from "./client";
import { Prisma } from "./generated/client";

const { atMost, minutes } = limits.signInTries;

/** Tries that began before this no longer count. */
export const triesForgotten = Prisma.sql`(
  now() - ${minutes}::int * interval '1 minute')`;

/** Better Auth finds an account by the address in small letters. */
const fingerprint = (email: string) =>
  createHash("sha256").update(email.toLowerCase()).digest("hex");

/**
 * Counts one more try to sign in to this address, before the password is looked
 * at. So of many tries at the same moment, no more than the limit get through.
 * False when there were too many already.
 */
export async function countSignInTry(
  database: Database,
  email: string,
): Promise<boolean> {
  const counted = await database.$executeRaw`
    INSERT INTO sign_in_tries AS t (address) VALUES (${fingerprint(email)})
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
): Promise<void> {
  await database.signInTries.deleteMany({
    where: { address: fingerprint(email) },
  });
}
