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
  /** The items that it gave. The run is then still there. */
  gave?: JsonObject[];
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
 * Writes the history of runs, as the history loop would have. The runs are gone,
 * unless one of their steps `gave` something. Returns the ids of the runs.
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
    const kept = Object.entries(run.steps ?? {}).flatMap(([nodeId, did]) => {
      const items = [did]
        .flat()
        .flatMap(({ gave = [], way = null }) =>
          gave.map((item) => ({ item, way })),
        );
      return items.length > 0 ? [{ nodeId, items }] : [];
    });
    return { line, actions, kept };
  });
  await addContent(database, workflowId, made);
  await database.runLine.createMany({ data: made.map(({ line }) => line) });
  await database.actionLine.createMany({
    data: made.flatMap(({ actions }) => actions),
  });
  return made.map(({ line }) => line.runId);
}

type Made = {
  line: Parameters<Database["runLine"]["create"]>[0]["data"] & {
    runId: string;
    status: RunStatus;
    startNode: string;
    createdAt: Date;
  };
  kept: { nodeId: string; items: { item: JsonObject; way: string | null }[] }[];
}[];

/** The runs themselves, for those that are still there. */
async function addContent(database: Database, workflowId: string, made: Made) {
  const there = made.filter(({ kept }) => kept.length > 0);
  if (there.length === 0) return;
  const { workspaceId, id: workflowVersionId } =
    await database.workflowVersion.findFirstOrThrow({
      where: { workflowId, isPrivate: false },
      orderBy: { number: "desc" },
    });
  await database.run.createMany({
    data: there.map(({ line, kept }) => ({
      id: line.runId,
      workspaceId,
      workflowId,
      workflowVersionId,
      status: line.status,
      historyStatus: line.status,
      startNode: line.startNode,
      triggerData:
        kept
          .find(({ nodeId }) => nodeId === line.startNode)
          ?.items.map(({ item }) => item) ?? [],
      createdAt: line.createdAt,
      startedAt: line.createdAt,
      finishedAt: line.createdAt,
    })),
  });
  await database.runStep.createMany({
    data: there.flatMap(({ line, kept }) =>
      kept
        .filter(({ nodeId }) => nodeId !== line.startNode)
        .map(({ nodeId, items }) => ({
          workspaceId,
          runId: line.runId,
          nodeId,
          status: "succeeded" as const,
          output: { kind: "full", items: items.map(({ item }) => item) },
          itemOrigins: items.map(() => [[line.startNode, 0]]),
          itemBranches: items.some(({ way }) => way !== null)
            ? items.map(({ way }) => way)
            : undefined,
          startedAt: line.createdAt,
          finishedAt: line.createdAt,
        })),
    ),
  });
}
