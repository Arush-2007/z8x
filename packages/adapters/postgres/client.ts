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

/** Opens the pool of connections. Make one per program, and `$disconnect` it. */
export function connectDatabase(url: string): Database {
  const config: pg.PoolConfig = {
    ...connectionOptions(url),
    Client: impatientClient(),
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
 * A client that closes its connection when a query gets no answer in time, so
 * that a broken one never goes back to the pool. The idle ones that were last
 * heard from before that query are most likely broken as well. They are closed
 * too, or each would cost another wait.
 */
export function impatientClient(limitMs = LONGEST_QUERY_MS): typeof pg.Client {
  const open = new Set<ImpatientClient>();

  class ImpatientClient extends pg.Client {
    private timer: NodeJS.Timeout | undefined;
    private lastHeardAt = Date.now();

    constructor(config?: string | pg.ClientConfig) {
      super(config);
      open.add(this);
      // Every query has its answer.
      this.on("drain", () => {
        clearTimeout(this.timer);
        this.timer = undefined;
        this.lastHeardAt = Date.now();
      });
      this.on("end", () => {
        clearTimeout(this.timer);
        open.delete(this);
      });
    }

    // `query` can be called in many ways, and all of them go through unchanged.
    override query(...args: unknown[]): never {
      const askedAt = Date.now();
      this.timer ??= setTimeout(() => {
        for (const client of open) {
          if (client === this || client.isSilentSince(askedAt)) client.drop();
        }
      }, limitMs);
      return Reflect.apply(super.query, this, args) as never;
    }

    private isSilentSince(time: number): boolean {
      return this.timer === undefined && this.lastHeardAt < time;
    }

    /** Closes the connection without asking the other side. */
    private drop() {
      const { connection } = this as unknown as {
        connection: { stream: { destroy(): void } };
      };
      connection.stream.destroy();
    }
  }
  return ImpatientClient;
}
