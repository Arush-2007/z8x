import { kmsMasterKey } from "../aws";
import { localMasterKey } from "../local";
import { isOnThisComputer } from "../this-computer";
import type { KeyMaker, MasterKey } from "./envelope";
import { lockingKey, openingKey } from "./key-pair";

export type Env = Record<string, string | undefined>;

/** What to tell a developer whose `.env` is older than this setting. */
export const NO_KEY =
  "Logins cannot be saved yet: LOCAL_MASTER_KEY is missing in .env. Copy its line from .env.example, and start again.";

/** A local key would let the web app open every login. */
const mayBeLocal = (env: Env) =>
  env.NODE_ENV !== "production" || isOnThisComputer(env);

/** Why the web app must not start in production, or null when it may. */
export function problemWithMasterKey(env: Env): string | null {
  if (env.LOGIN_OPENING_KEY) {
    return "LOGIN_OPENING_KEY is only for the worker. With it, the web app could open every saved login.";
  }
  try {
    keyMakerFor({ ...env, NODE_ENV: "production" });
    return null;
  } catch (error) {
    return error instanceof Error ? error.message : String(error);
  }
}

/** For the web app. Null when no key is set, only on a developer's computer. */
export function keyMakerFor(env: Env): KeyMaker | null {
  if (env.LOGIN_LOCKING_KEY) return lockingKey(env.LOGIN_LOCKING_KEY);
  return otherMasterKey(env, "LOGIN_LOCKING_KEY");
}

/** For the worker. Null when no key is set, only on a developer's computer. */
export function masterKeyFor(env: Env): MasterKey | null {
  if (env.LOGIN_OPENING_KEY) return openingKey(env.LOGIN_OPENING_KEY);
  return otherMasterKey(env, "LOGIN_OPENING_KEY");
}

function otherMasterKey(env: Env, usual: string): MasterKey | null {
  if (env.KMS_KEY_ARN) return kmsMasterKey(env.KMS_KEY_ARN);
  if (!mayBeLocal(env)) throw new Error(`${usual} is not set`);
  return env.LOCAL_MASTER_KEY ? localMasterKey(env.LOCAL_MASTER_KEY) : null;
}
