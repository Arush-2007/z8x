import { existsSync } from "node:fs";
import { join } from "node:path";
import { defineConfig } from "prisma/config";
import { databaseUrl, migrationUrl } from "./postgres/address";

const env = join(import.meta.dirname, "../../.env");
if (existsSync(env)) process.loadEnvFile(env);

export default defineConfig({
  schema: "postgres/schema.prisma",
  migrations: { path: "postgres/migrations" },
  // Not `env()`, which fails when it is missing: `prisma generate` needs no database.
  datasource: { url: migrationUrl(databaseUrl(process.env) ?? "") },
});
