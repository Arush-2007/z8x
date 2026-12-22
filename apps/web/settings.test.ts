import { readFileSync } from "node:fs";
import { parseEnv } from "node:util";
import { expect, test } from "vitest";
import { problemsWithSettings } from "./settings";

const good = {
  WEBHOOK_SECRET_KEY: "a1".repeat(32),
  BETTER_AUTH_SECRET: "b2".repeat(32),
  BETTER_AUTH_URL: "https://app.example.com",
  SIGN_UP_EMAILS: "*",
};

test("good settings may start", () => {
  expect(problemsWithSettings(good)).toEqual([]);
});

test.each(Object.keys(good))("%s must be set", (name) => {
  const problems = problemsWithSettings({ ...good, [name]: undefined });
  expect(problems).toEqual([expect.stringContaining(name)]);
  expect(problemsWithSettings({ ...good, [name]: "" })).toEqual(problems);
});

test("the public values of .env.example may not start", () => {
  const example = parseEnv(readFileSync(".env.example", "utf8"));
  expect(problemsWithSettings(example)).toEqual([
    expect.stringContaining("WEBHOOK_SECRET_KEY"),
    expect.stringContaining("BETTER_AUTH_SECRET is still the example"),
    expect.stringContaining("BETTER_AUTH_URL is still the example"),
  ]);
});

test.each([
  ["BETTER_AUTH_SECRET", "too short"],
  ["BETTER_AUTH_URL", "app.example.com"],
  ["SIGN_UP_EMAILS", "  "],
])("%s=%s may not start", (name, value) => {
  expect(problemsWithSettings({ ...good, [name]: value })).toHaveLength(1);
});
