import type { NodeList } from "@z8x/core/node-format";
import { nextTime } from "@z8x/core/triggers";
import type { Database } from "./client";

export interface WorkspaceSettings {
  name: string;
  timeZone: string;
}

export async function readWorkspaceSettings(
  database: Database,
  workspaceId: string,
): Promise<WorkspaceSettings> {
  return database.workspace.findUniqueOrThrow({
    where: { id: workspaceId },
    select: { name: true, timeZone: true },
  });
}

/**
 * Saves the name and the time zone. With a new time zone, each schedule that
 * names none of its own gets a new next time. One that is due already keeps its
 * time, so the worker still starts it.
 */
export async function saveWorkspaceSettings(
  database: Database,
  {
    workspaceId,
    name,
    timeZone,
    nodes,
  }: WorkspaceSettings & { workspaceId: string; nodes: NodeList },
): Promise<void> {
  await database.$transaction(async (tx) => {
    // Nobody publishes, and no schedule starts, until the new zone is saved.
    const [saved] = await tx.$queryRaw<{ timeZone: string }[]>`
      SELECT time_zone AS "timeZone" FROM workspaces
      WHERE id = ${workspaceId}::uuid FOR NO KEY UPDATE`;
    if (!saved) throw new Error(`There is no workspace ${workspaceId}`);
    await tx.workspace.update({
      where: { id: workspaceId },
      data: { name, timeZone },
    });
    if (saved.timeZone === timeZone) return;

    const schedules = await tx.$queryRaw<
      {
        id: string;
        type: string;
        version: number;
        settings: unknown;
        now: Date;
      }[]
    >`
      SELECT id, type, version, settings, clock_timestamp() AS now
      FROM triggers
      WHERE workspace_id = ${workspaceId}::uuid
        AND next_run_at > clock_timestamp()
      ORDER BY id FOR UPDATE`;
    const moved = schedules.flatMap(({ id, type, version, settings, now }) => {
      const node = nodes.find(type, version);
      if (node?.start?.kind !== "schedule") return [];
      const schedule = node.start.schedule(node.input.parse(settings));
      if (schedule.timeZone) return [];
      return [{ id, nextRunAt: nextTime(schedule, timeZone, now) }];
    });
    if (moved.length === 0) return;
    await tx.$executeRaw`
      UPDATE triggers t SET next_run_at = m."nextRunAt", updated_at = now()
      FROM jsonb_to_recordset(${JSON.stringify(moved)}::jsonb)
        AS m (id uuid, "nextRunAt" timestamptz)
      WHERE t.id = m.id AND t.workspace_id = ${workspaceId}::uuid`;
  });
}
