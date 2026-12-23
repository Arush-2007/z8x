import { kmsMasterKey } from "../aws";
import { localMasterKey } from "../local";
import { isOnThisComputer } from "../this-computer";
import type { MasterKey } from "./envelope";

export type Env = Record<string, string | undefined>;

/** What to tell a developer whose `.env` is older than this setting. */
export const NO_KEY =
  "Logins cannot be saved yet: LOCAL_MASTER_KEY is missing in .env. Copy its line from .env.example, and start again.";

const needsKms = (env: Env) =>
  env.NODE_ENV === "production" && !isOnThisComputer(env);

/** Why the web app must not start in production, or null when it may. */
export function problemWithMasterKey(env: Env): string | null {
  const isRight = env.KMS_KEY_ARN
    ? env.KMS_KEY_ARN.startsWith("arn:")
    : !needsKms({ ...env, NODE_ENV: "production" });
  return isRight
    ? null
    : "KMS_KEY_ARN must be the ARN of the AWS key that locks saved logins. LOCAL_MASTER_KEY works only on a developer's computer.";
}

/** Null when no key is set, which only happens on a developer's computer. */
export function masterKeyFor(env: Env): MasterKey | null {
  if (env.KMS_KEY_ARN) return kmsMasterKey(env.KMS_KEY_ARN);
  // A local key would let the web app open every login.
  if (needsKms(env)) throw new Error("KMS_KEY_ARN is not set");
  return env.LOCAL_MASTER_KEY ? localMasterKey(env.LOCAL_MASTER_KEY) : null;
}
