import type { ConnectionStore, SealedConnection } from "@z8x/core/contracts";
import { SignInExpiredError } from "@z8x/core/node-format";
import type { Database } from "../client";

/** Reads saved sign-ins, still sealed. `KeyVault` opens them. */
export function postgresConnectionStore(database: Database): ConnectionStore {
  return {
    async read(workspaceId, ids) {
      const rows = await database.connection.findMany({
        where: { workspaceId, id: { in: ids.filter(isUuid) } },
        select: {
          id: true,
          app: true,
          encryptedData: true,
          lockedKey: true,
          masterKeyVersion: true,
        },
      });
      return new Map(
        rows.map(({ id, app, ...sealed }): [string, SealedConnection] => [
          id,
          { id, app, sealed },
        ]),
      );
    },

    // Renewing arrives with the first app that needs it. Until then the customer
    // signs in again.
    async refresh() {
      throw new SignInExpiredError(
        "The app no longer accepts this connection. Connect it again.",
      );
    },
  };
}

/** Postgres refuses the whole query if one id is not a UUID. */
const isUuid = (id: string) =>
  /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(id);
