import {
  type ClaimedSpreadsheet,
  type MonthRow,
  type MonthRun,
  publishedWorkflow,
  type SpreadsheetStore,
  WHOLE_STEP,
} from "@z8x/core/contracts";
import { limits } from "@z8x/core/limits";
import type { Database } from "../client";
import { Prisma } from "../generated/client";
import { isInMonth } from "../month";

const { sql } = Prisma;

/** A run can fail in thousands of items. */
const ERRORS_PER_RUN = 3;
const RUNS_PER_PAGE = 200;
/** Behind every item of a run. */
const LAST_ITEM = 2_147_483_647;

/** The spreadsheets that wait, and what goes into them. Only for the worker. */
export function postgresSpreadsheetStore(database: Database): SpreadsheetStore {
  return {
    async claim({ claimForMs }) {
      const [claimed] = await database.$queryRaw<ClaimedSpreadsheet[]>`
        WITH next AS (
          SELECT id FROM spreadsheets
          WHERE made_at IS NULL AND problem IS NULL
            AND (claim_expires_at IS NULL OR claim_expires_at <= now())
          ORDER BY created_at LIMIT 1 FOR UPDATE SKIP LOCKED
        ),
        emptied AS (
          DELETE FROM spreadsheet_parts p USING next
          WHERE p.spreadsheet_id = next.id
        )
        UPDATE spreadsheets f SET tries = f.tries + 1,
          claim_expires_at = ${inMs(claimForMs)}
        FROM next, workspaces s
        WHERE f.id = next.id AND s.id = f.workspace_id
        RETURNING f.id::text, f.workspace_id::text AS "workspaceId",
          f.workflow_id::text AS "workflowId", f.month,
          s.time_zone AS "timeZone", f.tries`;
      return claimed ?? null;
    },

    async readVersions(asked) {
      const versions = await database.$queryRaw<{ document: unknown }[]>`
        WITH ended AS (
          SELECT l.run_id, l.version FROM run_lines l WHERE ${isAsked(asked)}
        )
        SELECT v.document FROM workflow_versions v
        WHERE v.workflow_id = ${asked.workflowId}::uuid
          AND v.workspace_id = ${asked.workspaceId}::uuid
          AND v.number IN (
            SELECT version FROM ended
            UNION
            -- A run can go on with a newer version after a pause.
            SELECT a.version FROM ended JOIN action_lines a USING (run_id))
        ORDER BY v.number DESC`;
      return versions.map(({ document }) => publishedWorkflow.parse(document));
    },

    readRuns: (asked, { after, atMost }) => database.$queryRaw<MonthRun[]>`
      SELECT l.number, ${runName} AS name, l.status::text,
        l.started_at AS "startedAt", l.finished_at AS "finishedAt",
        l.active_ms AS "activeMs",
        coalesce((
          SELECT jsonb_agg(jsonb_build_object(
            'stepId', e.node_id, 'error', e.error))
          FROM (
            SELECT a.node_id, a.error FROM action_lines a
            WHERE a.run_id = l.run_id AND a.error IS NOT NULL
            ORDER BY a.finished_at, a.node_id, a.place
            LIMIT ${ERRORS_PER_RUN}
          ) e
        ), '[]') AS errors
      FROM run_lines l
      WHERE ${isAsked(asked)} AND l.number > ${after}
      ORDER BY l.number LIMIT ${atMost}`,

    async readRows(asked, stepId, { after, atMost, mostBytes }) {
      const from = after ?? { number: 0, itemIndex: WHOLE_STEP };
      const found = await database.$queryRaw<
        (MonthRow & { lastRun: number; runs: number; onPage: number })[]
      >`
        -- The step may have done nothing in most runs, so these are counted.
        WITH lines AS MATERIALIZED (
          SELECT l.run_id, l.number, ${runName} AS name FROM run_lines l
          WHERE ${isAsked(asked)} AND l.number >= ${from.number}
          ORDER BY l.number LIMIT ${RUNS_PER_PAGE}
        ),
        page AS MATERIALIZED (
          SELECT l.number, l.run_id, l.name, given.*
          FROM lines l
          JOIN runs r ON r.id = l.run_id
            AND r.workspace_id = ${asked.workspaceId}::uuid
          CROSS JOIN LATERAL (
            -- What started the run. A run of a split has it in its parent.
            SELECT ${WHOLE_STEP}::int AS item_index, 'succeeded' AS status,
              r.created_at AS finished_at,
              jsonb_build_object('kind', 'full', 'items', r.trigger_data)
                AS output,
              NULL::jsonb AS branches, NULL AS error
            WHERE r.start_node = ${stepId} AND r.parent_run_id IS NULL
            UNION ALL
            SELECT s.item_index, s.status::text, s.finished_at, s.output,
              s.item_branches, s.error ->> 'message'
            FROM run_steps s
            WHERE s.run_id = r.id AND s.workspace_id = r.workspace_id
              AND s.node_id = ${stepId} AND s.node_id <> r.start_node
              AND s.status IN ('succeeded', 'failed')
              -- The items of a step that sends something have their own rows.
              AND (s.item_index <> ${WHOLE_STEP}::int OR NOT EXISTS (
                SELECT 1 FROM run_steps i
                WHERE i.run_id = s.run_id AND i.node_id = s.node_id
                  AND i.item_index > ${WHOLE_STEP}::int
                  AND i.status IN ('succeeded', 'failed')))
          ) given
          WHERE ${after === null} OR l.number > ${from.number}
            OR given.item_index > ${from.itemIndex}
          ORDER BY l.number, given.item_index LIMIT ${atMost}
        ),
        sized AS (
          SELECT *, sum(octet_length(output::text)) OVER in_order AS bytes,
            row_number() OVER in_order AS place
          FROM page WINDOW in_order AS (ORDER BY number, item_index)
        )
        SELECT looked.*, number, item_index AS "itemIndex",
          run_id::text AS "runId", name AS "runName", status,
          finished_at AS "finishedAt", output, branches, error
        FROM (
          SELECT coalesce(max(number), 0) AS "lastRun", count(*)::int AS runs,
            (SELECT count(*)::int FROM page) AS "onPage"
          FROM lines
        ) looked
        LEFT JOIN sized ON place = 1 OR bytes <= ${mostBytes}::bigint
        ORDER BY place`;
      const rows = found.filter(({ number }) => number !== null);
      const [looked] = found;
      const last = rows.at(-1);
      if (!looked) throw new Error("The query of a month gave no row");
      if (last && (rows.length < looked.onPage || rows.length === atMost)) {
        const { number, itemIndex } = last;
        return { rows, next: { number, itemIndex } };
      }
      return {
        rows,
        next:
          looked.runs === RUNS_PER_PAGE
            ? { number: looked.lastRun, itemIndex: LAST_ITEM }
            : null,
      };
    },

    async savePart(asked, { place, data }) {
      const saved = await database.$executeRaw`
        INSERT INTO spreadsheet_parts (workspace_id, spreadsheet_id, place,
          data)
        SELECT f.workspace_id, f.id, ${place}, ${data} FROM spreadsheets f
        WHERE ${isMine(asked)} FOR UPDATE`;
      return saved > 0;
    },

    async renew(asked, { claimForMs }) {
      const renewed = await database.$executeRaw`
        UPDATE spreadsheets f SET claim_expires_at = ${inMs(claimForMs)}
        WHERE ${isMine(asked)}`;
      return renewed > 0;
    },

    async finish(asked) {
      await database.$executeRaw`
        UPDATE spreadsheets f SET made_at = now(), claim_expires_at = NULL
        WHERE ${isMine(asked)}`;
    },

    async handBack(asked, { afterMs }) {
      await database.$executeRaw`
        UPDATE spreadsheets f SET claim_expires_at = ${inMs(afterMs)}
        WHERE ${isMine(asked)}`;
    },

    async giveUp(asked, problem) {
      await database.$executeRaw`
        WITH given_up AS (
          UPDATE spreadsheets f SET problem = ${problem},
            claim_expires_at = NULL
          WHERE ${isMine(asked)} RETURNING f.id
        )
        DELETE FROM spreadsheet_parts p USING given_up
        WHERE p.spreadsheet_id = given_up.id`;
    },

    async removeOld() {
      await database.$executeRaw`
        DELETE FROM spreadsheets WHERE created_at
          < now() - ${limits.hoursSpreadsheetsAreKept}::int * interval '1 hour'`;
    },
  };
}

const inMs = (ms: number) => sql`now() + ${ms}::int * interval '1 millisecond'`;

/** The spreadsheet `f` is still being made in this try. */
const isMine = ({ id, workspaceId, tries }: ClaimedSpreadsheet) => sql`(
  f.id = ${id}::uuid AND f.workspace_id = ${workspaceId}::uuid
  AND f.tries = ${tries} AND f.made_at IS NULL AND f.problem IS NULL)`;

/** The run of the line `l` belongs into the spreadsheet. */
const isAsked = (asked: ClaimedSpreadsheet) => sql`(
  l.workspace_id = ${asked.workspaceId}::uuid
  AND l.workflow_id = ${asked.workflowId}::uuid
  AND l.status IN ('succeeded', 'done_with_errors', 'failed', 'stopped')
  AND ${isInMonth(sql`l.finished_at`, sql`${asked.month}::text`, sql`${asked.timeZone}::text`)})`;

const runName = sql`coalesce(l.name, '#' || l.number)`;
