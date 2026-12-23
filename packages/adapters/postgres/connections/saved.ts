/**
 * What the web app does with saved logins. Nothing here returns a secret, not
 * even a sealed one.
 */
import type { Account } from "@z8x/core/connections";
import type { SealedSecret, WorkflowStep } from "@z8x/core/contracts";
import { WORK_CHANNEL } from "../channels";
import type { Database } from "../client";
import { Prisma } from "../generated/client";
import { isUnsure } from "../run-history";
import { RUN_CHANNEL } from "../runs/channel";
import { idOf } from "../runs-by-hand";

const { sql } = Prisma;

export interface SavedLogin {
  id: string;
  app: string;
  name: string;
  /** Null when the app cannot say whose it is. */
  accountName: string | null;
  /** What the person allowed at the app. */
  scopes: string[];
  /** When the app last refused it. */
  refusedAt: Date | null;
  createdAt: Date;
  updatedAt: Date;
}

/** Every function that takes this one finds nothing in another workspace. */
export interface LoginPlace {
  workspaceId: string;
  connectionId: string;
}

interface NewSecret {
  account: Account | null;
  scopes: string[];
  sealed: SealedSecret;
}

const shown = {
  id: true,
  app: true,
  name: true,
  accountName: true,
  scopes: true,
  refusedAt: true,
  createdAt: true,
  updatedAt: true,
} as const;

/** The saved logins of a workspace, or only those for one app. By name. */
export function listLogins(
  database: Database,
  { workspaceId, app }: { workspaceId: string; app?: string },
): Promise<SavedLogin[]> {
  return database.connection.findMany({
    where: { workspaceId, app },
    select: shown,
    orderBy: [{ name: "asc" }, { createdAt: "asc" }, { id: "asc" }],
  });
}

/** Null if the workspace has no such login. */
export async function readLogin(
  database: Database,
  { workspaceId, connectionId }: LoginPlace,
): Promise<SavedLogin | null> {
  const id = idOf(connectionId);
  return id
    ? database.connection.findFirst({
        where: { id, workspaceId },
        select: shown,
      })
    : null;
}

/**
 * The app and the permissions of each login that these steps use, by the login's
 * id, for `checkDraft`. Logins that do not exist in the workspace are left out.
 */
export async function readLoginsOf(
  database: Database,
  { workspaceId, steps }: { workspaceId: string; steps: WorkflowStep[] },
): Promise<Map<string, Pick<SavedLogin, "app" | "scopes">>> {
  const asked = steps.flatMap(({ connectionId }) =>
    connectionId && idOf(connectionId) ? [connectionId] : [],
  );
  if (asked.length === 0) return new Map();
  const rows = await database.connection.findMany({
    where: { workspaceId, id: { in: asked } },
    select: { id: true, app: true, scopes: true },
  });
  return new Map(rows.map(({ id, app, scopes }) => [id, { app, scopes }]));
}

/**
 * Saves a login. An account that the workspace has already is renewed instead: it
 * keeps its id and its name, and what waited for it goes on.
 */
export async function saveLogin(
  database: Database,
  login: NewSecret & { workspaceId: string; app: string; name: string },
): Promise<{ id: string }> {
  const { workspaceId, app, name, account, scopes, sealed } = login;
  return database.$transaction(async (tx) => {
    const [saved] = await tx.$queryRaw<{ id: string; isNew: boolean }[]>`
      INSERT INTO connections (workspace_id, app, name, account_id,
        account_name, scopes, encrypted_data, locked_key, master_key_version)
      VALUES (${workspaceId}::uuid, ${app}, ${name}, ${account?.id ?? null},
        ${account?.name ?? null}, ${scopes}, ${sealed.encryptedData},
        ${sealed.lockedKey}, ${sealed.masterKeyVersion})
      ON CONFLICT (workspace_id, app, account_id) DO UPDATE SET
        account_name = excluded.account_name, scopes = excluded.scopes,
        encrypted_data = excluded.encrypted_data,
        locked_key = excluded.locked_key,
        master_key_version = excluded.master_key_version,
        refused_at = NULL, updated_at = now()
      RETURNING id::text, xmax = 0 AS "isNew"`;
    if (!saved) throw new Error("The login was not saved");
    if (!saved.isNew) await wakeUsers(tx, workspaceId, saved.id);
    return { id: saved.id };
  });
}

/**
 * Puts a new secret into a saved login, which keeps its id. `other-account` means
 * that the new one belongs to somebody else, so workflows that use the login
 * would suddenly write to another account. Null if the workspace has no such
 * login for this app.
 */
export async function replaceSecret(
  database: Database,
  {
    workspaceId,
    connectionId,
    app,
    account,
    scopes,
    sealed,
  }: LoginPlace & NewSecret & { app: string },
): Promise<"replaced" | "other-account" | null> {
  const id = idOf(connectionId);
  if (!id) return null;
  return database.$transaction(async (tx) => {
    const [found] = await tx.$queryRaw<{ accountId: string | null }[]>`
      SELECT account_id AS "accountId" FROM connections
      WHERE id = ${id}::uuid AND workspace_id = ${workspaceId}::uuid
        AND app = ${app}
      FOR NO KEY UPDATE`;
    if (!found) return null;
    if (found.accountId !== (account?.id ?? null)) return "other-account";
    await tx.connection.update({
      where: { id, workspaceId },
      data: {
        ...sealed,
        scopes,
        accountName: account?.name ?? null,
        refusedAt: null,
      },
    });
    await wakeUsers(tx, workspaceId, id);
    return "replaced";
  });
}

/** Returns false if the workspace has no such login. */
export async function renameLogin(
  database: Database,
  { workspaceId, connectionId, name }: LoginPlace & { name: string },
): Promise<boolean> {
  const id = idOf(connectionId);
  if (!id) return false;
  const { count } = await database.connection.updateMany({
    where: { id, workspaceId },
    data: { name },
  });
  return count > 0;
}

export interface LoginUse {
  id: string;
  name: string;
  /** Its published version uses the login. Otherwise only its draft does. */
  isLive: boolean;
}

/** The workflows that would miss this login, in their draft or live version. */
export async function readLoginUses(
  database: Database,
  { workspaceId, connectionId }: LoginPlace,
): Promise<LoginUse[]> {
  const uses = usesOf(connectionId);
  return database.$queryRaw<LoginUse[]>`
    SELECT w.id::text, w.name, coalesce(v.document @> ${uses}, false) AS "isLive"
    FROM workflows w LEFT JOIN workflow_versions v
      ON v.id = w.active_version_id AND v.workspace_id = w.workspace_id
    WHERE w.workspace_id = ${workspaceId}::uuid
      AND (w.draft @> ${uses} OR v.document @> ${uses})
    ORDER BY w.name, w.id`;
}

/**
 * Deletes a login. `watched` means that a published workflow starts when
 * something changes there, so the database keeps the login. Null if the
 * workspace has no such login.
 */
export async function deleteLogin(
  database: Database,
  { workspaceId, connectionId }: LoginPlace,
): Promise<"deleted" | "watched" | null> {
  const id = idOf(connectionId);
  if (!id) return null;
  return database.$transaction(async (tx) => {
    // Publishing a trigger that watches with it has to wait, and then finds that
    // the login is gone.
    const found = await tx.$queryRaw<unknown[]>`
      SELECT 1 FROM connections
      WHERE id = ${id}::uuid AND workspace_id = ${workspaceId}::uuid
      FOR UPDATE`;
    if (found.length === 0) return null;
    await tx.check.deleteMany({
      where: { connectionId: id, workspaceId, triggers: { none: {} } },
    });
    const watched = await tx.check.count({
      where: { connectionId: id, workspaceId },
    });
    if (watched > 0) return "watched";
    await tx.connection.delete({ where: { id, workspaceId } });
    return "deleted";
  });
}

/** Matches a draft or a version with a step that uses this login. */
const usesOf = (connectionId: string) =>
  sql`${JSON.stringify({ steps: [{ connectionId }] })}::jsonb`;

/**
 * After a login got a new secret: its checks are due at once, and the runs that
 * paused because the app refused it go on. A run in which something may have been
 * sent still waits for a person's answer about that.
 */
async function wakeUsers(
  tx: Prisma.TransactionClient,
  workspaceId: string,
  id: string,
): Promise<void> {
  // A look that is going on compares this time with its own start, so it must be
  // the time of this statement and not of the whole transaction.
  await tx.$executeRaw`
    UPDATE checks SET next_check_at = clock_timestamp()
    WHERE connection_id = ${id}::uuid AND workspace_id = ${workspaceId}::uuid`;
  await tx.$queryRaw`
    WITH paused AS (
      SELECT r.id FROM runs r
      JOIN workflow_versions v ON v.id = r.workflow_version_id
      WHERE r.workspace_id = ${workspaceId}::uuid AND r.status = 'paused'
        AND v.document @> ${usesOf(id)}
        AND EXISTS (
          SELECT 1 FROM run_steps f, jsonb_array_elements(v.document -> 'steps') s
          WHERE f.run_id = r.id AND f.status = 'waiting'
            AND f.error ->> 'kind' = 'sign-in-expired'
            AND s ->> 'id' = f.node_id AND s ->> 'connectionId' = ${id})
        AND NOT EXISTS (
          SELECT 1 FROM run_steps f WHERE f.run_id = r.id AND ${isUnsure})
      -- Whoever locks several runs takes them in this order, so that no two
      -- wait for each other.
      ORDER BY r.id
      FOR UPDATE OF r
    ),
    resumed AS (
      UPDATE runs r SET status = 'queued', wake_at = now()
      FROM paused WHERE r.id = paused.id
      RETURNING r.id
    ),
    told AS (SELECT pg_notify(${RUN_CHANNEL}, id::text) FROM resumed)
    SELECT (SELECT count(*)::int FROM told) AS told,
      pg_notify(${WORK_CHANNEL}, '')::text AS woken`;
}
