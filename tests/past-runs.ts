import { randomUUID } from "node:crypto";
import type { Database, RunStatus } from "@z8x/adapters/postgres";
import type { JsonObject } from "@z8x/core/contracts";

/** One thing that a step did. Without anything it worked, with one item. */
export interface PastLine {
  way?: string;
  items?: number;
  arrived?: number;
  kept?: JsonObject;
  /** The step failed, unless `wentOn`. */
  error?: string;
  wentOn?: boolean;
  /** How long it took. Null for a trigger. */
  ms?: number | null;
  waitedFor?: string;
}

export interface PastRun {
  /** Such as `2026-12-24T08:00:00Z`. */
  at: string;
  status?: RunStatus;
  name?: string;
  activeMs?: number;
  startNode?: string;
  parentRunId?: string;
  version?: number;
  steps?: Record<string, PastLine | PastLine[]>;
}

interface Workflow {
  workspaceId: string;
  workflowId: string;
}

/**
 * Writes the history of runs whose content is gone, as the history loop would
 * have. Returns the ids of the runs.
 */
export async function addPastRuns(
  database: Database,
  { workspaceId, workflowId }: Workflow,
  runs: PastRun[],
): Promise<string[]> {
  const before = await database.runLine.count({ where: { workflowId } });
  const made = runs.map((run, index) => {
    const { at, status = "succeeded", activeMs = 1_000, version = 1 } = run;
    const start = new Date(at).getTime();
    const isOver = !["queued", "running", "waiting", "paused"].includes(status);
    const line = {
      runId: randomUUID(),
      workspaceId,
      workflowId,
      number: before + index + 1,
      name: run.name ?? null,
      version,
      status,
      startNode: run.startNode ?? "order",
      parentRunId: run.parentRunId ?? null,
      activeMs,
      createdAt: new Date(start),
      startedAt: status === "queued" ? null : new Date(start),
      finishedAt: isOver ? new Date(start + activeMs) : null,
    };
    let time = start;
    const actions = Object.entries(run.steps ?? {}).flatMap(([nodeId, did]) =>
      [did].flat().map((one, place) => {
        const { ms = 1_000, items = one.error && !one.wentOn ? 0 : 1 } = one;
        const startedAt = ms === null ? null : new Date(time);
        time += ms ?? 0;
        return {
          runId: line.runId,
          workspaceId,
          workflowId,
          nodeId,
          place,
          version,
          status: one.error && !one.wentOn ? "failed" : "succeeded",
          way: one.way ?? null,
          items,
          arrived: one.arrived ?? 1,
          kept: one.kept,
          error: one.error ?? null,
          startedAt,
          finishedAt: new Date(time),
          waitedFor: one.waitedFor ?? null,
        } as const;
      }),
    );
    return { line, actions };
  });
  await database.runLine.createMany({ data: made.map(({ line }) => line) });
  await database.actionLine.createMany({
    data: made.flatMap(({ actions }) => actions),
  });
  return made.map(({ line }) => line.runId);
}
