import { localDatabaseUrl } from "@z8x/adapters/postgres";

/** The Postgres server on which the tests make and drop their own databases. */
export const testServer = () =>
  process.env.TEST_DATABASE_URL ||
  localDatabaseUrl(process.env.POSTGRES_PORT || "5432", "postgres");
