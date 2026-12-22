import {
  connectDatabase,
  type Database,
  databaseUrl,
} from "@z8x/adapters/postgres";

let connected: Database | undefined;

/** One pool of connections for the whole web app, opened by the first request. */
export function database(): Database {
  connected ??= connectDatabase(databaseAddress());
  return connected;
}

export function databaseAddress(): string {
  const url = databaseUrl(process.env);
  if (!url) throw new Error("DATABASE_URL is not set");
  return url;
}

export function setting(name: string): string {
  const value = process.env[name];
  if (!value) throw new Error(`${name} is not set`);
  return value;
}
