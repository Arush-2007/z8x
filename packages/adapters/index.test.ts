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

test("large results need a lasting place everywhere but on this computer", async () => {
  const start = (env: Record<string, string>) =>
    connectAdapters({
      DATABASE_URL,
      BETTER_AUTH_URL: "https://app.example.com",
      RESEND_API_KEY: "unused",
      EMAIL_FROM: "hello@example.com",
      ...env,
    });
  expect(() => start({})).toThrow("FILES_BUCKET is not set");
  await start({ FILES_BUCKET: "files", FILES_REGION: "ap-south-1" }).close();
  await start({ FILES_FOLDER: "/var/lib/z8x" }).close();
});
