import { randomBytes } from "node:crypto";
import { testServer } from "../server";

const PORT = "3100";

export const address = `http://localhost:${PORT}`;
/** The page with only the settings panels: `panel-page.ts`. */
export const PANEL_PORT = 3101;
export const panelPage = `http://localhost:${PANEL_PORT}`;
export const webhookKey = "a1".repeat(32);

/** The people of the tests. Everyone else is refused. Each test has its own. */
export const people = [
  "amit",
  "anna",
  "arjun",
  "asha",
  "bell",
  "ben",
  "bruno",
  "canvas",
  "carla",
  "chitra",
  "cut",
  "dana",
  "dark",
  "deepa",
  "dev",
  "doubt",
  "divya",
  "emil",
  "ended",
  "execute",
  "expired",
  "farah",
  "farid",
  "fatima",
  "forgot",
  "gita",
  "hana",
  "hema",
  "hugo",
  "ines",
  "isha",
  "john",
  "kavya",
  "keys",
  "kiran",
  "kofi",
  "large",
  "lata",
  "late",
  "leela",
  "light",
  "lina",
  "linked",
  "live",
  "logo",
  "maya",
  "meera",
  "mira",
  "mohan",
  "moved",
  "neha",
  "newer",
  "nila",
  "nina",
  "nora",
  "numbers",
  "ojas",
  "omar",
  "pages",
  "paula",
  "phone",
  "pooja",
  "priya",
  "quinn",
  "rahul",
  "ravi",
  "renamed",
  "rohan",
  "sana",
  "second",
  "sheet",
  "size",
  "sizes",
  "stop",
  "sunil",
  "switch",
  "tara",
  "theo",
  "tina",
  "uday",
  "uma",
  "unset",
  "vault",
  "vera",
  "vikram",
  "wanda",
  "watcher",
  "weight",
  "widen",
  "widens",
  "wrong",
  "yash",
  "zara",
  "zoya",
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
  WEBHOOK_DIRECT_URL: "https://hooks.example.com",
  WEBHOOK_INBOX_URL: "https://inbox.example.com",
  SIGN_UP_EMAILS: people.map(emailOf).join(", "),
  GOOGLE_CLIENT_ID: "",
  GOOGLE_CLIENT_SECRET: "",
  GOOGLE_PICKER_KEY: "",
  GITHUB_CLIENT_ID: "",
  GITHUB_CLIENT_SECRET: "",
});
