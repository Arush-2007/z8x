/** For the worker alone. `.dependency-cruiser.mjs` keeps the web app from it. */
import type { KeyVault } from "@z8x/core/contracts";
import { TemporaryError } from "@z8x/core/node-format";
import { keyVaultWith } from "./envelope";
import { type Env, masterKeyFor, NO_KEY } from "./master-key";

/**
 * Without a key, a developer's worker still starts and runs every workflow that
 * needs no login.
 */
export function keyVaultFor(env: Env): KeyVault {
  const master = masterKeyFor(env);
  if (master) return keyVaultWith(master);
  console.warn(NO_KEY);
  const refuse = async () => {
    throw new TemporaryError(NO_KEY);
  };
  return { seal: refuse, newSeal: refuse, open: refuse };
}
