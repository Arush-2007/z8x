import {
  connectDatabase,
  type Database,
  databaseUrl,
} from "@z8x/adapters/postgres";

let connected: Database | undefined;

/** One pool of connections for the whole web app, opened by the first request. */
export function database(): Database {
  if (!connected) {
    const url = databaseUrl(process.env);
    if (!url) throw new Error("DATABASE_URL is not set");
    connected = connectDatabase(url);
  }
  return connected;
}

export function setting(name: string): string {
  const value = process.env[name];
  if (!value) throw new Error(`${name} is not set`);
  return value;
}
