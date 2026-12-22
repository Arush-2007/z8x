import { randomBytes } from "node:crypto";

const PORT = "3100";

export const address = `http://localhost:${PORT}`;
/** The page with only the settings panels: `panel-page.ts`. */
export const PANEL_PORT = 3101;
export const panelPage = `http://localhost:${PANEL_PORT}`;
export const webhookKey = "a1".repeat(32);

/** The people of the tests. Everyone else is refused. Each test has its own. */
export const people = [
  "anna",
  "asha",
  "dark",
  "dev",
  "farah",
  "hana",
  "isha",
  "john",
  "kiran",
  "leela",
  "light",
  "maya",
  "nila",
  "omar",
  "pages",
  "priya",
  "ravi",
  "size",
  "tara",
  "uma",
  "vikram",
  "zara",
] as const;
export type Person = (typeof people)[number];
export const emailOf = (person: Person) => `${person}@example.com`;

/** A database of its own, made again for every run of the tests. */
export function databaseUrl(): string {
  const url = new URL(
    process.env.TEST_DATABASE_URL ??
      "postgresql://z8x:z8x@localhost:5432/postgres",
  );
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
  WEBHOOK_DIRECT_URL: "https://hooks.example.com",
  WEBHOOK_INBOX_URL: "https://inbox.example.com",
  SIGN_UP_EMAILS: people.map(emailOf).join(", "),
  GOOGLE_CLIENT_ID: "",
  GOOGLE_CLIENT_SECRET: "",
  GITHUB_CLIENT_ID: "",
  GITHUB_CLIENT_SECRET: "",
});
