import type { AskedTable, TableStore } from "@z8x/core/contracts";
import { limits } from "@z8x/core/limits";
import type { Database } from "../client";

/** Only for the worker. */
export function postgresTableStore(database: Database): TableStore {
  return {
    take: (atMost) => database.$queryRaw<AskedTable[]>`
      WITH next AS (
        SELECT id FROM asked_tables
        WHERE taken_at IS NULL
          AND created_at > now() - ${limits.secondsPerTable} * interval '1 second'
        ORDER BY created_at LIMIT ${atMost} FOR UPDATE SKIP LOCKED
      )
      UPDATE asked_tables t SET taken_at = now() FROM next
      WHERE t.id = next.id
      RETURNING t.id::text, t.workspace_id::text AS "workspaceId",
        t.connection_id::text AS "connectionId", t.node_type AS type,
        t.node_version AS version, t.file, t.tab,
        t.heading_row AS "headingRow"`,

    async answer({ id, workspaceId }, answer) {
      await database.$executeRaw`
        UPDATE asked_tables SET answer = ${JSON.stringify(answer)}::jsonb
        WHERE id = ${id}::uuid AND workspace_id = ${workspaceId}::uuid`;
    },
  };
}
