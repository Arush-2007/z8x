import { randomUUID } from "node:crypto";
import {
  type Database,
  type KeptBecause,
  type RunStatus,
  WORK_CHANNEL,
} from "@z8x/adapters/postgres";
import { postgresHistoryStore } from "@z8x/adapters/postgres/history";
import { postgresRunStore } from "@z8x/adapters/postgres/runs";
import { postgresSpreadsheetStore } from "@z8x/adapters/postgres/spreadsheets";
import type {
  Adapters,
  HttpRequest,
  HttpResponse,
  JsonObject,
} from "@z8x/core/contracts";
import { startRunLoop } from "@z8x/core/engine";
import { startHistoryLoop } from "@z8x/core/history";
import { startSpreadsheetLoop } from "@z8x/core/spreadsheets";
import { nodes } from "@z8x/nodes";
import type { publishReal } from "../real-workflow";
import { databaseUrl } from "./settings";

type Workflow = Awaited<ReturnType<typeof publishReal>>;

/**
 * Adds a run and wakes the workers. The tests share a database, so a run that no
 * worker may take has another status than `queued`.
 */
export async function addRun(
  database: Database,
  { workspaceId, workflowId, workflowVersionId, startNode }: Workflow,
  triggerData: JsonObject[],
  more: Partial<Parameters<typeof changeRun>[2]> = {},
): Promise<string> {
  const { id } = await database.run.create({
    data: {
      workspaceId,
      workflowId,
      workflowVersionId,
      startNode,
      triggerData,
      ...more,
    },
  });
  await wake(database);
  return id;
}

export const changeRun = (
  database: Database,
  id: string,
  data: {
    status?: RunStatus;
    keptBecause?: KeptBecause;
    createdAt?: Date;
    startedAt?: Date;
    finishedAt?: Date;
    wakeAt?: Date;
    claimedBy?: string | null;
    claimExpiresAt?: Date | null;
  },
) => database.run.update({ where: { id }, data });

const wake = (database: Database) =>
  database.$queryRaw`SELECT pg_notify(${WORK_CHANNEL}, '')::text`;

/**
 * A real worker for the runs of all tests. What is sent to `https://<name>.test`
 * goes to the function with that name.
 */
export function startWorker(
  database: Database,
  outside: Record<
    string,
    (request: HttpRequest) => Promise<Partial<HttpResponse>>
  >,
) {
  const missing = {} as never;
  const adapters: Adapters = {
    runs: postgresRunStore(database, databaseUrl()),
    http: {
      async send(request) {
        const name = new URL(request.url).hostname.split(".")[0] ?? "";
        const answer = await outside[name]?.(request);
        return { status: 200, headers: {}, body: null, ...answer };
      },
    },
    connections: missing,
    files: missing,
    keys: missing,
    triggers: missing,
    code: missing,
    memory: missing,
    history: postgresHistoryStore(database),
    spreadsheets: postgresSpreadsheetStore(database),
    tables: missing,
    emails: missing,
    emailSender: missing,
  };
  const loops = [
    startRunLoop(
      { adapters, nodes, workerId: randomUUID() },
      { lookEveryMs: 500 },
    ),
    startHistoryLoop({
      adapters,
      nodes,
      every: { write: 500, removeOld: 3_600_000 },
    }),
    startSpreadsheetLoop({ adapters, nodes }),
  ];
  return async () => {
    for (const loop of loops) loop.stop();
    await Promise.all(loops.map((loop) => loop.finished));
  };
}
