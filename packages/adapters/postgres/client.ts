import { PrismaPg } from "@prisma/adapter-pg";
import { PrismaClient } from "./generated/client";

export type Database = PrismaClient;

/** Opens the pool of connections. Make one per program, and `$disconnect` it. */
export function connectDatabase(url: string): Database {
  return new PrismaClient({
    adapter: new PrismaPg({
      connectionString: url,
      // Prisma reads and writes every time as UTC, whatever the server is set
      // to. Without this, times are hours wrong on a server set to India.
      options: "-c timezone=UTC",
    }),
  });
}
