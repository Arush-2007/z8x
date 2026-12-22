import { kmsMasterKey } from "../aws";
import { localMasterKey } from "../local";
import type { MasterKey } from "./envelope";

export type Env = Record<string, string | undefined>;

/** What to tell a developer whose `.env` is older than this setting. */
export const NO_KEY =
  "Logins cannot be saved yet: LOCAL_MASTER_KEY is missing in .env. Copy its line from .env.example, and start again.";

/** Null when no key is set, which only happens on a developer's computer. */
export function masterKeyFor(env: Env): MasterKey | null {
  if (env.KMS_KEY_ARN) return kmsMasterKey(env.KMS_KEY_ARN);
  if (env.NODE_ENV === "production") {
    // A local key would let the web app open every login.
    throw new Error("KMS_KEY_ARN is not set");
  }
  return env.LOCAL_MASTER_KEY ? localMasterKey(env.LOCAL_MASTER_KEY) : null;
}
