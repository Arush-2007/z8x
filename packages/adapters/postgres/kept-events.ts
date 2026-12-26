import { limits } from "@z8x/core/limits";
import { WORK_CHANNEL } from "./channels";
import type { Database } from "./client";
import type { WorkflowScope } from "./drafts";
import { Prisma } from "./generated/client";
import { runsPerMonth, thisMonth } from "./month";
import { RUN_CHANNEL } from "./runs/channel";
import { idOf } from "./runs-by-hand";
import { type StoppedBecause, stoppedBecause } from "./stopped";

const { sql } = Prisma;

/** The events that wait for a person to start or discard them, of one workflow. */
export interface KeptEvents {
  workflowId: string;
  workflowName: string;
  count: number;
  /** How many can never run: the step that they started no longer exists. */
  lost: number;
  /** So many are kept that later ones are not. */
  isFull: boolean;
  /** While the workflow is stopped, none of them can be started. */
  stopped: StoppedBecause | null;
  latestAt: Date;
}

/** All of a workflow, or only one. */
type Chosen = WorkflowScope & { runId?: string };

/**
 * Whether the live version still has the trigger that an event was read by. The
 * row `e` has the event's `workflow_id`, `workflow_version_id` and `start_node`.
 */
export const canStart = (e: Prisma.Sql) => sql`EXISTS (
  SELECT 1 FROM workflow_versions v
  CROSS JOIN jsonb_array_elements(v.document -> 'steps') AS step
  JOIN triggers t ON t.workflow_id = ${e}.workflow_id
    AND t.start_node = ${e}.start_node
  WHERE v.id = ${e}.workflow_version_id AND step ->> 'id' = ${e}.start_node
    AND step ->> 'type' = t.type AND (step -> 'version')::int = t.version)`;

/** The workflows of a workspace that have kept events, or only this one. */
export async function listKeptEvents(
  database: Database,
  { workspaceId, workflowId }: { workspaceId: string; workflowId?: string },
): Promise<KeptEvents[]> {
  const isAsked =
    workflowId === undefined
      ? Prisma.empty
      : sql`AND r.workflow_id = ${idOf(workflowId)}::uuid`;
  const found = await database.$queryRaw<Omit<KeptEvents, "isFull">[]>`
    SELECT w.id::text AS "workflowId", w.name AS "workflowName",
      sum(e.count)::int AS count,
      coalesce(sum(e.count) FILTER (WHERE NOT ${canStart(sql`e`)}), 0)::int AS lost,
      ${stoppedBecause} AS stopped, max(e.latest_at) AS "latestAt"
    FROM (
      SELECT r.workflow_id, r.workflow_version_id, r.start_node,
        count(*) AS count, max(r.created_at) AS latest_at
      FROM runs r
      WHERE r.workspace_id = ${workspaceId}::uuid AND r.status = 'kept'
        ${isAsked}
      GROUP BY r.workflow_id, r.workflow_version_id, r.start_node
    ) e
    JOIN workflows w ON w.id = e.workflow_id
    JOIN workspaces s ON s.id = w.workspace_id
    GROUP BY w.id, s.id
    ORDER BY "latestAt" DESC, w.id`;
  return found.map((events) => ({
    ...events,
    isFull: events.count >= limits.keptEventsPerWorkflow,
  }));
}

export type StartKeptAnswer =
  /** `left` found no room in this month. `lost` can never run. */
  | { result: "started"; started: number; left: number; lost: number }
  /** The workflow is still stopped, or again. */
  | { result: "stopped" }
  /** Somebody else has started or discarded them. */
  | { result: "too-late" };

/**
 * Starts kept events with the version that is live now, the oldest first. Each
 * counts as a run of this month, so the ones without room stay where they are.
 * Null if the workspace has no such workflow.
 */
export async function startKeptEvents(
  database: Database,
  chosen: Chosen,
): Promise<StartKeptAnswer | null> {
  return database.$transaction(async (tx) => {
    const [workflow] = await tx.$queryRaw<
      { stopped: StoppedBecause | null; perMonth: number }[]
    >`
      SELECT ${stoppedBecause} AS stopped, ${runsPerMonth} AS "perMonth"
      FROM workflows w JOIN workspaces s ON s.id = w.workspace_id
      WHERE w.id = ${idOf(chosen.workflowId)}::uuid
        AND w.workspace_id = ${chosen.workspaceId}::uuid`;
    if (!workflow) return null;
    if (workflow.stopped) return { result: "stopped" };

    // Of two people who press at once, the second waits here and finds nothing.
    const locked = await tx.$queryRaw<{ id: string }[]>`
      SELECT r.id::text FROM runs r WHERE ${isChosen(chosen)}
      ORDER BY r.id FOR UPDATE`;
    if (locked.length === 0) return { result: "too-late" };

    // The row must be there to be locked, or two workflows that start their
    // events together would each count the whole month as free.
    const [usage] = await tx.$queryRaw<{ runs: number }[]>`
      INSERT INTO usage (workspace_id, month)
      VALUES (${chosen.workspaceId}::uuid, ${thisMonth})
      ON CONFLICT (workspace_id, month) DO UPDATE SET runs = usage.runs
      RETURNING runs`;
    const room = Math.max(0, workflow.perMonth - (usage?.runs ?? 0));

    const [counted] = await tx.$queryRaw<{ started: number; able: number }[]>`
      WITH kinds AS MATERIALIZED (
        SELECT e.*, ${canStart(sql`e`)} AS can_start FROM (
          SELECT DISTINCT r.workflow_id, r.workflow_version_id, r.start_node
          FROM runs r WHERE ${isChosen(chosen)}
        ) e
      ),
      able AS (
        SELECT r.id, r.created_at FROM runs r
        JOIN kinds USING (workflow_id, workflow_version_id, start_node)
        WHERE r.id = ANY(${locked.map(({ id }) => id)}::uuid[]) AND can_start
      ),
      started AS (
        UPDATE runs r SET status = 'queued', wake_at = now(),
          workflow_version_id = w.active_version_id
        FROM workflows w
        WHERE w.id = r.workflow_id AND r.id IN (
          SELECT id FROM able ORDER BY created_at, id LIMIT ${room})
        RETURNING r.id
      ),
      counted AS (
        UPDATE usage SET runs = runs + (SELECT count(*) FROM started)
        WHERE workspace_id = ${chosen.workspaceId}::uuid
          AND month = ${thisMonth}
      ),
      woken AS (SELECT pg_notify(${WORK_CHANNEL}, '') FROM started LIMIT 1),
      told AS (SELECT pg_notify(${RUN_CHANNEL}, id::text) FROM started)
      SELECT (SELECT count(*)::int FROM started) AS started,
        (SELECT count(*)::int FROM able) AS able,
        (SELECT count(*)::int FROM woken) AS woken,
        (SELECT count(*)::int FROM told) AS told`;
    const { started = 0, able = 0 } = counted ?? {};
    return {
      result: "started",
      started,
      left: able - started,
      lost: locked.length - able,
    };
  });
}

/**
 * Discards kept events. They stay in the run history as stopped, so that one
 * that is sent again is still known. Returns how many there were.
 */
export async function discardKeptEvents(
  database: Pick<Database, "$queryRaw">,
  chosen: Chosen,
): Promise<number> {
  const [answer] = await database.$queryRaw<{ discarded: number }[]>`
    WITH chosen AS (
      SELECT r.id FROM runs r WHERE ${isChosen(chosen)}
      ORDER BY r.id FOR UPDATE
    ),
    discarded AS (
      UPDATE runs r SET status = 'stopped', finished_at = now() FROM chosen
      WHERE r.id = chosen.id AND r.status = 'kept'
      RETURNING r.id
    ),
    told AS (SELECT pg_notify(${RUN_CHANNEL}, id::text) FROM discarded)
    SELECT count(*)::int AS discarded FROM told`;
  return answer?.discarded ?? 0;
}

const isChosen = ({ workspaceId, workflowId, runId }: Chosen) => sql`(
  r.workflow_id = ${idOf(workflowId)}::uuid
  AND r.workspace_id = ${workspaceId}::uuid AND r.status = 'kept'
  ${runId === undefined ? Prisma.empty : sql`AND r.id = ${idOf(runId)}::uuid`})`;
