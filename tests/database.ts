import { randomUUID } from "node:crypto";
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { connectDatabase, type Database } from "@z8x/adapters/postgres";
import pg from "pg";
import { afterAll, beforeAll } from "vitest";

const server =
  process.env.TEST_DATABASE_URL ??
  "postgresql://z8x:z8x@localhost:5432/postgres";
const migrations = "packages/adapters/postgres/migrations";

/** Gives a test file its own database with every table, and drops it afterwards. */
export function testDatabase(): () => Database {
  const name = `z8x_test_${randomUUID().replaceAll("-", "")}`;
  const url = new URL(server);
  url.pathname = name;
  let database: Database;

  beforeAll(async () => {
    await query(server, `CREATE DATABASE ${name}`);
    for (const folder of readdirSync(migrations).sort()) {
      if (folder.endsWith(".toml")) continue;
      const file = join(migrations, folder, "migration.sql");
      await query(url.href, readFileSync(file, "utf8"));
    }
    database = connectDatabase(url.href);
  });
  afterAll(async () => {
    await database?.$disconnect();
    await query(server, `DROP DATABASE IF EXISTS ${name} WITH (FORCE)`);
  });
  return () => database;
}

async function query(url: string, sql: string) {
  const client = new pg.Client({ connectionString: url });
  await client.connect();
  try {
    await client.query(sql);
  } finally {
    await client.end();
  }
}
