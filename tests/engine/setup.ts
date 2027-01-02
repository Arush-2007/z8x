import { randomUUID } from "node:crypto";
import { mkdtempSync } from "node:fs";
import net from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { localFileStore } from "@z8x/adapters/local";
import { type Database, WORK_CHANNEL } from "@z8x/adapters/postgres";
import {
  postgresConnectionStore,
  type Renewal,
} from "@z8x/adapters/postgres/connections";
import { postgresRunStore } from "@z8x/adapters/postgres/runs";
import type {
  Adapters,
  HttpRequest,
  HttpResponse,
  JsonObject,
  Loop,
} from "@z8x/core/contracts";
import { workflowDraft } from "@z8x/core/contracts";
import { type EngineSettings, startRunLoop } from "@z8x/core/engine";
import type { NodeList } from "@z8x/core/node-format";
import { prepareVersion } from "@z8x/core/references";
import { testDatabase } from "../database";
import { testServer } from "../server";
import { testNodes } from "./nodes";

export { testNodes } from "./nodes";

/** `[id, type, settings]`, and the connection if it has one. */
type Step = [
  id: string,
  type: string,
  settings?: JsonObject,
  connection?: string,
];
/** `"a > b"`, or `"a:even > b"` for a line that leaves by a branch. */
type Line = string;

export type Answer = (
  request: HttpRequest,
) =>
  | Promise<Partial<HttpResponse> | undefined>
  | Partial<HttpResponse>
  | undefined;

/** Everything a test of the engine needs, on a database of its own. */
export function engineTest() {
  const database = testDatabase();
  const files = localFileStore(mkdtempSync(join(tmpdir(), "z8x-test-")));

  /** Adapters whose way out to other apps is a function of the test. */
  const adapters = (
    answer: Answer = () => undefined,
    renewal: Partial<Renewal> = {},
  ): Adapters => {
    const missing = {} as never;
    const http: Adapters["http"] = {
      send: async (request) => ({
        status: 200,
        headers: {},
        body: null,
        ...(await answer(request)),
      }),
    };
    // Only turns the bytes into text. `packages/adapters/keys` has the real one.
    const seal = (secret: string) => ({
      encryptedData: Uint8Array.from(Buffer.from(secret)),
      lockedKey: new Uint8Array(),
      masterKeyVersion: "test",
    });
    const keys: Adapters["keys"] = {
      open: async (_workspaceId, { encryptedData }) =>
        Buffer.from(encryptedData).toString(),
      seal: async (_workspaceId, secret) => seal(secret),
      newSeal: async () => seal,
    };
    return {
      runs: postgresRunStore(database(), databaseUrl()),
      connections: postgresConnectionStore(database(), {
        keys,
        http,
        env: {},
        ...renewal,
      }),
      files,
      http,
      keys,
      triggers: missing,
      code: missing,
      memory: missing,
      history: missing,
      spreadsheets: missing,
      tables: missing,
      emails: missing,
      emailSender: missing,
    };
  };

  let url = "";
  const databaseUrl = () => url;
  const findUrl = async () => {
    const [row] = await database().$queryRaw<{ name: string }[]>`
      SELECT current_database() AS name`;
    const server = new URL(testServer());
    server.pathname = row?.name ?? "";
    url = server.href;
  };

  return {
    database,
    adapters,
    files,
    databaseUrl,
    /** Call it in `beforeAll`. */
    findUrl,

    async workspace(): Promise<string> {
      const { id } = await database().workspace.create({
        data: { name: "Test" },
      });
      return id;
    },

    /** Publishes a workflow made of the test nodes. The step `begin` is there already. */
    async workflow(
      workspaceId: string,
      steps: Step[],
      lines: Line[],
      options: { runsAtOnce?: number; isPrivate?: boolean } = {},
    ) {
      const draft = workflowDraft.parse({
        inputs: [],
        steps: [["begin", "begin"] as Step, ...steps].map(
          ([id, type, settings = {}, connectionId = null]) => ({
            id,
            name: id,
            type,
            version: 1,
            settings,
            connectionId,
          }),
        ),
        lines: lines.map((line) => {
          const [from = "", to = ""] = line.split(" > ");
          const [id, branch = null] = from.split(":");
          return { from: id, to, branch };
        }),
      });
      const { id: workflowId } = await database().workflow.create({
        data: {
          workspaceId,
          name: "Test",
          draft,
          runsAtOnce: options.runsAtOnce,
        },
      });
      const { id: workflowVersionId } = await database().workflowVersion.create(
        {
          data: {
            workspaceId,
            workflowId,
            number: 1,
            document: prepareVersion(draft, testNodes()),
            isPrivate: options.isPrivate,
          },
        },
      );
      return { workspaceId, workflowId, workflowVersionId };
    },

    /** Adds runs to the queue the way a trigger does. Returns their ids. */
    async start(
      workflow: {
        workspaceId: string;
        workflowId: string;
        workflowVersionId: string;
      },
      items: JsonObject[] = [{ n: 1 }],
      count = 1,
    ): Promise<string[]> {
      const ids = Array.from({ length: count }, () => randomUUID());
      await database().$transaction([
        database().run.createMany({
          data: ids.map((id) => ({
            id,
            ...workflow,
            startNode: "begin",
            triggerData: items,
          })),
        }),
        database().$queryRaw`SELECT pg_notify(${WORK_CHANNEL}, '')::text`,
      ]);
      return ids;
    },

    worker(
      options: {
        answer?: Answer;
        adapters?: Adapters;
        nodes?: NodeList;
        settings?: Partial<EngineSettings>;
        workerId?: string;
      } = {},
    ): Loop & { id: string } {
      const id = options.workerId ?? randomUUID();
      const loop = startRunLoop(
        {
          adapters: options.adapters ?? adapters(options.answer),
          nodes: options.nodes ?? testNodes(),
          workerId: id,
        },
        { firstRetryMs: 10, lookEveryMs: 200, ...options.settings },
      );
      return { ...loop, id };
    },

    run: (id: string) => database().run.findUniqueOrThrow({ where: { id } }),

    steps: (runId: string) =>
      database().runStep.findMany({
        where: { runId },
        orderBy: [
          { startedAt: "asc" },
          { nodeId: "asc" },
          { itemIndex: "asc" },
        ],
      }),

    /** Waits until none of these runs is queued or running. */
    async settled(ids: string[], database_: Database = database()) {
      await until(async () => {
        const open = await database_.run.count({
          where: { id: { in: ids }, status: { in: ["queued", "running"] } },
        });
        return open === 0;
      });
    },
  };
}

export async function until(
  isTrue: () => boolean | Promise<boolean>,
  forMs = 20_000,
): Promise<void> {
  const end = Date.now() + forMs;
  while (!(await isTrue())) {
    if (Date.now() > end) throw new Error("It did not happen in time");
    await pause(10);
  }
}

export const pause = (ms: number) =>
  new Promise<void>((resolve) => setTimeout(resolve, ms));

/** The number that a test node sent. */
export const sentNumber = ({ body }: HttpRequest) => (body as { n: number }).n;

export const numbers = (count: number) =>
  Array.from({ length: count }, (_, n) => ({ n }));

/**
 * A way to the database that can go silent without closing, as when its host
 * dies. New connections work again afterwards.
 */
export async function phoneLine(databaseUrl: string) {
  const target = new URL(databaseUrl);
  const calls = new Set<{
    isDead: boolean;
    near: net.Socket;
    far: net.Socket;
  }>();
  let word = "";
  let isCut = false;
  const server = net.createServer((near) => {
    const far = net.connect(Number(target.port || 5432), target.hostname);
    const call = { isDead: false, near, far };
    calls.add(call);
    near.on("data", (data) => {
      if (call.isDead) return;
      far.write(data);
      if (word && data.includes(word)) {
        isCut = true;
        call.isDead = true;
      }
    });
    far.on("data", (data) => {
      if (!call.isDead) near.write(data);
    });
    for (const [socket, other] of [
      [near, far],
      [far, near],
    ] as const) {
      socket.on("error", () => {});
      socket.on("close", () => {
        if (!call.isDead) other.destroy();
      });
    }
  });
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  const url = new URL(databaseUrl);
  url.hostname = "127.0.0.1";
  url.port = String((server.address() as net.AddressInfo).port);
  return {
    url: url.href,
    /** The call that says this word is not heard from again. */
    cutAfter(text: string) {
      word = text;
    },
    isCut: () => isCut,
    cutNow() {
      for (const call of calls) call.isDead = true;
    },
    close() {
      for (const { near, far } of calls) {
        near.destroy();
        far.destroy();
      }
      server.close();
    },
  };
}
