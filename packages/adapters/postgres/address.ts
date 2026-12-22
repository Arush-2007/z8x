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
