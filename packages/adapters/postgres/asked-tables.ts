import type { AskedTable, TableAnswer } from "@z8x/core/contracts";
import { limits } from "@z8x/core/limits";
import type { Database } from "./client";
import { idOf } from "./runs-by-hand";

/**
 * Asks the worker what a table is like now. Returns the id of the question. The
 * login must be one of the workspace, for this app.
 */
export async function askTable(
  database: Database,
  {
    workspaceId,
    connectionId,
    app,
    type,
    version,
    file,
    tab,
    headingRow,
  }: Omit<AskedTable, "id"> & { app: string },
): Promise<{ id: string } | "no-login" | "too-many"> {
  const [, [asked]] = await database.$transaction([
    // Two that count at the same moment would both find room for one more.
    database.$executeRaw`
      SELECT 1 FROM workspaces WHERE id = ${workspaceId}::uuid
      FOR NO KEY UPDATE`,
    database.$queryRaw<{ hasLogin: boolean; id: string | null }[]>`
      WITH login AS (
        SELECT id, workspace_id FROM connections
        WHERE id = ${idOf(connectionId)}::uuid
          AND workspace_id = ${workspaceId}::uuid AND app = ${app}
      ),
      -- Nobody came back for the answer.
      old AS (
        DELETE FROM asked_tables WHERE workspace_id = ${workspaceId}::uuid
          AND created_at <= now() - interval '1 minute'
      ),
      added AS (
        INSERT INTO asked_tables
          (workspace_id, connection_id, node_type, node_version, file, tab,
            heading_row)
        SELECT workspace_id, id, ${type}, ${version}, ${file}, ${tab},
          ${headingRow}::int
        FROM login
        WHERE (
          SELECT count(*) FROM asked_tables
          WHERE workspace_id = ${workspaceId}::uuid
            AND created_at > now() - interval '1 minute'
        ) < ${limits.tablesAskedAtOncePerWorkspace}
        RETURNING id
      )
      SELECT EXISTS (SELECT 1 FROM login) AS "hasLogin",
        (SELECT id::text FROM added) AS id`,
  ]);
  if (!asked?.hasLogin) return "no-login";
  return asked.id === null ? "too-many" : { id: asked.id };
}

/** The answer, once. Null while the worker has none. */
export async function takeTableAnswer(
  database: Database,
  workspaceId: string,
  id: string,
): Promise<TableAnswer | null> {
  const [answered] = await database.$queryRaw<{ answer: TableAnswer }[]>`
    DELETE FROM asked_tables
    WHERE id = ${idOf(id)}::uuid AND workspace_id = ${workspaceId}::uuid
      AND answer IS NOT NULL
    RETURNING answer`;
  return answered?.answer ?? null;
}

/** Nobody waits for the answer any more. */
export async function forgetTable(
  database: Database,
  workspaceId: string,
  id: string,
): Promise<void> {
  await database.askedTable.deleteMany({ where: { id, workspaceId } });
}
