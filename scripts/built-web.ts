import { cpSync } from "node:fs";

const built = "apps/web/.next/standalone/apps/web";

/**
 * Puts the same files beside the built web app as its image has, and returns the
 * program that starts it. Run it from the root, after `npm run build`.
 */
export function prepareBuiltWeb(): string {
  cpSync("apps/web/.next/static", `${built}/.next/static`, { recursive: true });
  cpSync("apps/web/public", `${built}/public`, { recursive: true });
  return `${built}/server.js`;
}
