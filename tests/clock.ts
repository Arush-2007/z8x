import { connectDatabase, type Database } from "@z8x/adapters/postgres";
import { onTestFinished } from "vitest";

/**
 * The same database, but its clocks can be set. It finds our `now()` before its
 * own one, so the queries need no change.
 */
export async function databaseWithClock(
  database: Database,
  databaseUrl: string,
): Promise<{ database: Database; setClock: (moment: Date) => Promise<void> }> {
  await database.$executeRaw`CREATE SCHEMA IF NOT EXISTS clock`;
  await database.$executeRaw`
    CREATE TABLE IF NOT EXISTS clock.shows (moment timestamptz)`;
  await database.$executeRaw`
    CREATE OR REPLACE FUNCTION clock.now() RETURNS timestamptz STABLE
    LANGUAGE sql AS 'SELECT moment FROM clock.shows'`;
  const url = new URL(databaseUrl);
  url.searchParams.set(
    "options",
    "-c timezone=UTC -c search_path=clock,pg_catalog,public",
  );
  const withClock = connectDatabase(url.href, 2);
  onTestFinished(() => withClock.$disconnect());
  return {
    database: withClock,
    async setClock(moment) {
      await database.$transaction([
        database.$executeRaw`DELETE FROM clock.shows`,
        database.$executeRaw`INSERT INTO clock.shows VALUES (${moment})`,
      ]);
    },
  };
}
