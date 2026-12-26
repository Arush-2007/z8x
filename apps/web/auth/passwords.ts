import { hash, verify } from "@node-rs/argon2";
import { verifyPassword } from "better-auth/crypto";

/**
 * 64 MiB of memory, gone over three times: well above the least that OWASP
 * advises. It takes about as long as scrypt did, so the time of an answer hardly
 * tells whose password is still an old one.
 */
const COST = { memoryCost: 65_536, timeCost: 3, parallelism: 1 };

/** The same letters can reach us in different bytes from different devices. */
const plain = (password: string) => password.normalize("NFKC");

/** How Better Auth saves and checks passwords. */
export const passwords = {
  /** With Argon2id, which is the default of the library. */
  hash: (password: string) => hash(plain(password), COST),
  /** Passwords from before Argon2id are saved with Better Auth's own scrypt. */
  verify: (saved: { hash: string; password: string }) =>
    saved.hash.startsWith("$argon2")
      ? verify(saved.hash, plain(saved.password))
      : verifyPassword(saved),
};
