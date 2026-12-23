/** For the web app: it can seal a login, and not open one. */
import type { Sealer } from "@z8x/core/contracts";
import { sealerWith } from "./envelope";
import { type Env, masterKeyFor } from "./master-key";

export { NO_KEY, problemWithMasterKey } from "./master-key";

/** Null when no master key is set, which only happens in development. */
export function sealerFor(env: Env): Sealer | null {
  const master = masterKeyFor(env);
  return master && sealerWith(master);
}
