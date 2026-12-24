type Env = Record<string, string | undefined>;

/**
 * Where the database is. On a developer's computer `POSTGRES_PORT` is enough:
 * `compose.yaml` starts Postgres on that port. `DATABASE_URL` names any other
 * one, as in production. Without either there is no address to guess.
 */
export const databaseUrl = ({ DATABASE_URL, POSTGRES_PORT }: Env) =>
  DATABASE_URL ||
  (POSTGRES_PORT ? localDatabaseUrl(POSTGRES_PORT, "z8x") : undefined);

/** A database on the server that `compose.yaml` starts. */
export const localDatabaseUrl = (port: string, name: string) =>
  `postgresql://z8x:z8x@localhost:${port}/${name}`;

/**
 * The same address for `prisma migrate`, which has names of its own for a
 * checked certificate. With the usual ones it connects without checking, and
 * says nothing.
 */
export function migrationUrl(url: string): string {
  if (!URL.canParse(url)) return url;
  const address = new URL(url);
  const { searchParams } = address;
  if (searchParams.get("sslmode") !== "verify-full") return url;
  const certificate = searchParams.get("sslrootcert");
  searchParams.set("sslmode", "require");
  searchParams.set("sslaccept", "strict");
  searchParams.delete("sslrootcert");
  if (certificate) searchParams.set("sslcert", certificate);
  return address.href;
}
