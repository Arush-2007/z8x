import { expect, test } from "vitest";
import { connectAdapters } from ".";

const DATABASE_URL = "postgresql://unused";

test.each(["production", undefined])(
  "with NODE_ENV %s, emails need a service everywhere but on this computer",
  async (NODE_ENV) => {
    const start = (BETTER_AUTH_URL: string) =>
      connectAdapters({ DATABASE_URL, NODE_ENV, BETTER_AUTH_URL });
    expect(() => start("https://app.example.com")).toThrow(
      "RESEND_API_KEY and EMAIL_FROM are not set",
    );
    await start("http://127.0.0.1:3001").close();
  },
);
