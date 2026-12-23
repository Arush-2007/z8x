import { createHttpClient } from "@z8x/adapters/http";
import { sealerFor } from "@z8x/adapters/keys";
import type { Database } from "@z8x/adapters/postgres";
import { type Login, logins } from "@z8x/core/connections";
import type { HttpClient, Sealer } from "@z8x/core/contracts";
import type { NodeList } from "@z8x/core/node-format";
import { nodes } from "@z8x/nodes";
import { database } from "../database";

/**
 * What logging in needs. Tests pass an app of their own. The web app takes only
 * the half of the keys that seals, because only the worker opens logins.
 */
export interface LoginTools {
  database: Database;
  /** Null when a developer's `.env` has no key yet. */
  sealer: Sealer | null;
  http: HttpClient;
  logins: readonly Login[];
  nodes: NodeList;
  /** Holds our own id and secret at each app, and our own address. */
  env: Record<string, string | undefined>;
}

let made: Omit<LoginTools, "database"> | undefined;

export function loginTools(): LoginTools {
  made ??= {
    sealer: sealerFor(process.env),
    http: createHttpClient(),
    logins,
    nodes,
    env: process.env,
  };
  return { database: database(), ...made };
}
