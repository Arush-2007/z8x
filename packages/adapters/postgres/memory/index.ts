import { createHash } from "node:crypto";
import type { Memory } from "@z8x/core/contracts";
import type { Database } from "../client";

/** An index of Postgres holds at most about 2,700 bytes. */
const LONGEST_KEY = 500;

/**
 * A key as the table holds it. Postgres refuses U+0000 and half an emoji, and a
 * long key is replaced by its fingerprint.
 */
export function savedKey(key: string): string {
  const clean = key.replaceAll("\0", "").toWellFormed();
  if (clean.length <= LONGEST_KEY) return clean;
  return `sha256:${createHash("sha256").update(clean).digest("hex")}`;
}

/**
 * Which keys a step has seen before, read in one query. The engine saves new ones
 * together with the step's result: see `saveKeys` in `runs`.
 */
export function postgresMemory(database: Database): Memory {
  return {
    async seen({ workspaceId, workflowId, stepId, runId }, keys) {
      const asked = keys.map((key) => [key, savedKey(key)] as const);
      const found = await database.$queryRaw<{ key: string }[]>`
        WITH RECURSIVE known AS (
          SELECT key, run_id FROM remembered_items
          WHERE workspace_id = ${workspaceId}::uuid
            AND workflow_id = ${workflowId}::uuid AND node_id = ${stepId}
            AND key = ANY(${[...new Set(asked.map(([, saved]) => saved))]})
        ),
        -- From each run up to the first one of its split.
        up AS (
          SELECT r.id AS run_id, r.id, r.parent_run_id, r.repeat_of FROM runs r
          WHERE r.workspace_id = ${workspaceId}::uuid AND (
            r.id = ${runId}::uuid OR r.id IN (SELECT run_id FROM known))
          UNION ALL
          SELECT up.run_id, r.id, r.parent_run_id, r.repeat_of
          FROM up JOIN runs r ON r.id = up.parent_run_id
        ),
        first AS (
          SELECT run_id, id, coalesce(repeat_of, id) AS event FROM up
          WHERE parent_run_id IS NULL
        )
        SELECT known.key FROM known
        LEFT JOIN first mine ON mine.run_id = ${runId}::uuid
        LEFT JOIN first other ON other.run_id = known.run_id
        WHERE known.run_id IS DISTINCT FROM ${runId}::uuid
          -- Another run of the same split has really seen it. An earlier run of
          -- the same event may not have finished with it.
          AND (other.event = mine.event AND other.id <> mine.id) IS NOT TRUE`;
      const seen = new Set(found.map(({ key }) => key));
      return new Set(
        asked.flatMap(([key, saved]) => (seen.has(saved) ? [key] : [])),
      );
    },
  };
}
