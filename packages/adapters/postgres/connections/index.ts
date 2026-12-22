import {
  type AppLogin,
  logins as allLogins,
  askForTokens,
  clientOf,
  findLogin,
  type Login,
  openConnection,
} from "@z8x/core/connections";
import type {
  ConnectionStore,
  HttpClient,
  KeyVault,
  SealedConnection,
} from "@z8x/core/contracts";
import { SignInExpiredError } from "@z8x/core/node-format";
import type { Database } from "../client";
import type { Prisma } from "../generated/client";
import { idOf } from "../runs-by-hand";

/** What renewing a sign-in needs, besides the database. */
export interface Renewal {
  keys: KeyVault;
  http: HttpClient;
  /** Holds our own id and secret at each app. */
  env: Record<string, string | undefined>;
  logins?: readonly Login[];
}

/**
 * A renewal waits for KMS twice and for the app once. Others that wait for the
 * same row give up earlier by themselves, and try again.
 */
const LONGEST_RENEWAL_MS = 25_000;

/** For the worker: reads saved sign-ins, still sealed, and renews them. */
export function postgresConnectionStore(
  database: Database,
  { keys, http, env, logins = allLogins }: Renewal,
): ConnectionStore {
  /** The steps of one worker that need the same renewal share it. */
  const running = new Map<string, Promise<SealedConnection>>();

  async function renew(workspaceId: string, refused: SealedConnection) {
    const { id, app } = refused;
    const login = findLogin(app, logins);
    const renewed = await database.$transaction(
      async (tx) => {
        const saved = await lockConnection(tx, workspaceId, id);
        if (!saved) return null;
        if (!isSame(saved, refused)) return saved;
        const sealed =
          login?.kind === "app"
            ? await newSecret(workspaceId, saved, login)
            : null;
        // Saved here and not thrown: an error would undo it.
        await tx.connection.update({
          where: { id, workspaceId },
          data: sealed ?? { refusedAt: new Date() },
        });
        return sealed && { id, app, sealed };
      },
      { timeout: LONGEST_RENEWAL_MS },
    );
    if (renewed) return renewed;
    throw new SignInExpiredError(
      login?.kind === "key"
        ? `${login.name}: the key was not accepted. It may be wrong or expired. Replace it in Credentials.`
        : `${login?.name ?? app} no longer accepts this login. Connect it again in Credentials.`,
    );
  }

  /** Null when only the person can log in again. */
  async function newSecret(
    workspaceId: string,
    saved: SealedConnection,
    login: AppLogin,
  ) {
    const client = clientOf(login, env);
    const { secrets } = await openConnection(keys, workspaceId, saved);
    const { refresh_token } = secrets;
    if (!client || !refresh_token) return null;
    try {
      const tokens = await askForTokens(http, login, client, {
        grant_type: "refresh_token",
        refresh_token,
      });
      // Many apps give a new refresh token only sometimes.
      return await keys.seal(
        workspaceId,
        JSON.stringify({ ...secrets, ...tokens.secrets }),
      );
    } catch (error) {
      if (error instanceof SignInExpiredError) return null;
      throw error;
    }
  }

  return {
    async read(workspaceId, ids) {
      const rows = await database.connection.findMany({
        where: { workspaceId, id: { in: ids.filter(idOf) } },
        select: sealedColumns,
      });
      return new Map(rows.map((row) => [row.id, asSealed(row)]));
    },

    refresh(workspaceId, refused) {
      const place = `${workspaceId}:${refused.id}`;
      const already = running.get(place);
      if (already) return already;
      const renewal = renew(workspaceId, refused).finally(() =>
        running.delete(place),
      );
      running.set(place, renewal);
      return renewal;
    },
  };
}

const sealedColumns = {
  id: true,
  app: true,
  encryptedData: true,
  lockedKey: true,
  masterKeyVersion: true,
} as const;

const asSealed = ({
  id,
  app,
  ...sealed
}: SealedConnection["sealed"] &
  Pick<SealedConnection, "id" | "app">): SealedConnection => ({
  id,
  app,
  sealed,
});

/** Only one worker renews at a time. The others then find what it saved. */
async function lockConnection(
  tx: Prisma.TransactionClient,
  workspaceId: string,
  id: string,
): Promise<SealedConnection | null> {
  await tx.$queryRaw`
    SELECT 1 FROM connections
    WHERE id = ${idOf(id)}::uuid AND workspace_id = ${workspaceId}::uuid
    FOR NO KEY UPDATE`;
  const row = await tx.connection.findFirst({
    where: { id, workspaceId },
    select: sealedColumns,
  });
  return row && asSealed(row);
}

const isSame = (a: SealedConnection, b: SealedConnection) =>
  Buffer.compare(a.sealed.encryptedData, b.sealed.encryptedData) === 0;
