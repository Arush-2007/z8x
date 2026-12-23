import { readFileSync } from "node:fs";
import { parseEnv } from "node:util";
import { expect, test } from "vitest";
import { databaseUrl, migrationUrl } from "./address";

test("the port of Postgres is set in one place", () => {
  const example = parseEnv(readFileSync(".env.example", "utf8"));
  expect(databaseUrl(example)).toBe("postgresql://z8x:z8x@localhost:5432/z8x");
  expect(databaseUrl({ ...example, POSTGRES_PORT: "15432" })).toBe(
    "postgresql://z8x:z8x@localhost:15432/z8x",
  );
  expect(readFileSync("compose.yaml", "utf8")).toMatch(
    /"127\.0\.0\.1:\$\{POSTGRES_PORT:-5432\}:5432"/,
  );
});

test("a full address is used as it is", () => {
  const url = "postgresql://someone@db.example.com/app";
  expect(databaseUrl({ DATABASE_URL: url, POSTGRES_PORT: "15432" })).toBe(url);
});

test("no settings give no address, so production cannot start on a wrong one", () => {
  expect(databaseUrl({})).toBeUndefined();
  expect(databaseUrl({ DATABASE_URL: "", POSTGRES_PORT: "" })).toBeUndefined();
});

test("prisma migrate checks the certificate of the database too", () => {
  const url = "postgresql://a:p%40ss@db.example.com:25060/app";
  expect(
    migrationUrl(`${url}?sslmode=verify-full&sslrootcert=/etc/ca.crt`),
  ).toBe(`${url}?sslmode=require&sslaccept=strict&sslcert=%2Fetc%2Fca.crt`);
  expect(migrationUrl(`${url}?sslmode=verify-full`)).toBe(
    `${url}?sslmode=require&sslaccept=strict`,
  );
  expect(migrationUrl(url)).toBe(url);
  expect(migrationUrl("")).toBe("");
});
