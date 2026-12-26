import { type Database, WORK_CHANNEL } from "@z8x/adapters/postgres";
import { postgresMemory } from "@z8x/adapters/postgres/memory";
import type { HttpRequest, JsonObject } from "@z8x/core/contracts";
import type { EngineSettings } from "@z8x/core/engine";
import type { NodeList } from "@z8x/core/node-format";
import { nodes } from "@z8x/nodes";
import { afterEach, beforeAll } from "vitest";
import { type Answer, engineTest, until } from "./engine/setup";

/** The real nodes and the real memory, on a database of its own. */
export function realTest() {
  const t = engineTest();
  beforeAll(t.findUrl);
  const db = () => t.database();
  let workers: ReturnType<typeof t.worker>[] = [];
  const stopWorkers = async () => {
    for (const worker of workers) worker.stop();
    await Promise.all(workers.map(({ finished }) => finished));
    workers = [];
  };
  afterEach(stopWorkers);

  return {
    ...t,
    db,
    stopWorkers,

    work(
      answer?: Answer,
      options: { nodes?: NodeList; settings?: Partial<EngineSettings> } = {},
    ) {
      const adapters = {
        ...t.adapters(answer),
        memory: postgresMemory(db()),
      };
      workers.push(t.worker({ nodes, adapters, ...options }));
    },

    /** Adds a run and wakes the workers, as a trigger does. */
    async start(
      workflow: {
        workspaceId: string;
        workflowId: string;
        workflowVersionId: string;
        startNode: string;
      },
      triggerData: JsonObject[],
    ): Promise<string> {
      const [{ id }] = await db().$transaction([
        db().run.create({ data: { ...workflow, triggerData } }),
        db().$queryRaw`SELECT pg_notify(${WORK_CHANNEL}, '')::text`,
      ]);
      return id;
    },

    /** Waits until this run has ended, also if it waits first. */
    ended: (runId: string) =>
      until(async () => (await t.run(runId)).finishedAt !== null),

    /** The step as a whole. */
    async step(runId: string, nodeId: string) {
      const found = await db().runStep.findFirst({
        where: { runId, nodeId, itemIndex: -1 },
      });
      if (!found) throw new Error(`The step “${nodeId}” has no row`);
      return found;
    },

    /** The time that a sleeping run waits for has come. */
    wakeNow: (runId: string) => endWait(db(), runId),
  };
}

const endWait = (database: Database, runId: string) =>
  database.$transaction([
    database.run.update({ where: { id: runId }, data: { wakeAt: new Date() } }),
    database.approval.updateMany({
      where: { runId, answer: null },
      data: { expiresAt: new Date() },
    }),
  ]);

/** Writes down what was sent, such as `offer | Yes`. */
export function outside() {
  const sent: string[] = [];
  return {
    sent,
    answer: ({ url, body }: HttpRequest) => {
      const texts = body as Record<string, string>;
      const said = Object.keys(texts)
        .sort()
        .map((name) => texts[name]);
      sent.push([new URL(url).hostname.split(".")[0], ...said].join(" | "));
      return undefined;
    },
  };
}
