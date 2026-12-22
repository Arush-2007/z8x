import { randomBytes } from "node:crypto";
import { testServer } from "../server";

const PORT = "3100";

export const address = `http://localhost:${PORT}`;
export const webhookKey = "a1".repeat(32);

/** The people of the tests. Everyone else is refused. Each test has its own. */
export const people = [
  "anna",
  "asha",
  "bell",
  "ben",
  "canvas",
  "carla",
  "cut",
  "dana",
  "dark",
  "doubt",
  "emil",
  "ended",
  "execute",
  "expired",
  "farid",
  "fatima",
  "gita",
  "hana",
  "hugo",
  "ines",
  "john",
  "kofi",
  "large",
  "leela",
  "light",
  "lina",
  "live",
  "logo",
  "maya",
  "nina",
  "nora",
  "newer",
  "numbers",
  "omar",
  "pages",
  "paula",
  "phone",
  "quinn",
  "ravi",
  "size",
  "sizes",
  "stop",
  "tara",
] as const;
export type Person = (typeof people)[number];
export const emailOf = (person: Person) => `${person}@example.com`;

/** A database of its own, made again for every run of the tests. */
export function databaseUrl(): string {
  const url = new URL(testServer());
  url.pathname = "z8x_browser_tests";
  return url.href;
}

export const serverEnv = () => ({
  NODE_ENV: "production",
  PORT,
  DATABASE_URL: databaseUrl(),
  WEBHOOK_SECRET_KEY: webhookKey,
  BETTER_AUTH_SECRET: randomBytes(32).toString("hex"),
  BETTER_AUTH_URL: address,
  SIGN_UP_EMAILS: people.map(emailOf).join(", "),
  GOOGLE_CLIENT_ID: "",
  GOOGLE_CLIENT_SECRET: "",
  GITHUB_CLIENT_ID: "",
  GITHUB_CLIENT_SECRET: "",
});
