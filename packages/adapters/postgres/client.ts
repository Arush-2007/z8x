import { PrismaPg } from "@prisma/adapter-pg";
import pg from "pg";
import { PrismaClient } from "./generated/client";

export type Database = PrismaClient;

/**
 * How long a query may take. A database host that dies does not always close its
 * connections, and without a limit a query on one waits for many minutes. Well
 * under the 30 seconds that a worker's claim lasts, so a save can be tried again.
 */
const LONGEST_QUERY_MS = 10_000;
/** Postgres itself gives up a little sooner, so a slow query keeps its connection. */
const LONGEST_STATEMENT_MS = 8_000;

/**
 * Opens the pool of connections. Make one per program, and `$disconnect` it.
 *
 * @param atMost how many connections it may hold. In a deploy, the old and the new
 *   program are both connected for a moment, so count each of them twice.
 */
export function connectDatabase(url: string, atMost = 10): Database {
  const config: pg.PoolConfig = {
    ...connectionOptions(url),
    max: atMost,
    // Prisma reads and writes every time as UTC, whatever the server is set
    // to. Without this, times are hours wrong on a server set to India.
    options: "-c timezone=UTC",
    // When the first query on a dead connection gives up, the ones that were
    // idle all that time are gone too. Otherwise each would cost another wait.
    idleTimeoutMillis: LONGEST_QUERY_MS,
    Client: ImpatientClient,
  };
  return new PrismaClient({ adapter: new PrismaPg(config) });
}

export const connectionOptions = (url: string) => ({
  connectionString: url,
  connectionTimeoutMillis: LONGEST_QUERY_MS,
  statement_timeout: LONGEST_STATEMENT_MS,
  keepAlive: true,
});

/**
 * Closes its connection when a query gets no answer in time, so that a broken
 * one never goes back to the pool.
 */
export class ImpatientClient extends pg.Client {
  private timer: NodeJS.Timeout | undefined;

  constructor(config?: string | pg.ClientConfig) {
    super(config);
    const stopWaiting = () => {
      clearTimeout(this.timer);
      this.timer = undefined;
    };
    // Every query has its answer, or none can come any more.
    this.on("drain", stopWaiting);
    this.on("end", stopWaiting);
  }

  // `query` can be called in many ways, and all of them go through unchanged.
  override query(...args: unknown[]): never {
    this.timer ??= setTimeout(() => this.drop(), LONGEST_QUERY_MS);
    return Reflect.apply(super.query, this, args) as never;
  }

  /** Closes the connection without asking the other side. */
  private drop() {
    const { connection } = this as unknown as {
      connection: { stream: { destroy(): void } };
    };
    connection.stream.destroy();
  }
}
