import { connectDatabase, type Database } from "@z8x/adapters/postgres";

let connected: Database | undefined;

/** One pool of connections for the whole web app, opened by the first request. */
export function database(): Database {
  connected ??= connectDatabase(setting("DATABASE_URL"));
  return connected;
}

export function setting(name: string): string {
  const value = process.env[name];
  if (!value) throw new Error(`${name} is not set`);
  return value;
}
