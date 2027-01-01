// A worker in a program of its own, so that a test can kill or freeze it. What
// it sends goes into the table `sent`, which stands for the outside world.
import { connectDatabase } from "@z8x/adapters/postgres";
import { postgresRunStore } from "@z8x/adapters/postgres/runs";
import type { Adapters } from "@z8x/core/contracts";
import { startRunLoop } from "@z8x/core/engine";
import pg from "pg";
import { testNodes } from "./nodes";

const [, , url = "", turnedAround] = process.argv;
const outside = new pg.Pool({ connectionString: url, max: 3 });
const missing = {} as never;
const adapters: Adapters = {
  runs: postgresRunStore(connectDatabase(url), url),
  http: {
    async send({ method, url: address, body }) {
      const response = { status: 200, headers: {}, body: null };
      if (method === "GET") return response;
      const { key, n } = body as { key: string; n: number };
      const wait = () =>
        new Promise((resolve) => setTimeout(resolve, Math.random() * 4));
      await wait();
      await outside.query(
        "INSERT INTO sent (key, n, app) VALUES ($1, $2, $3)",
        [key, n, address.split("/").at(-1)],
      );
      await wait();
      return response;
    },
  },
  connections: missing,
  files: missing,
  keys: missing,
  triggers: missing,
  code: missing,
  memory: missing,
  history: missing,
  spreadsheets: missing,
  tables: missing,
  emails: missing,
  emailSender: missing,
};

startRunLoop(
  {
    adapters,
    nodes: testNodes({ turnedAround: turnedAround === "true" }),
    workerId: String(process.pid),
  },
  { claimForMs: 600, saveEveryMs: 100, lookEveryMs: 50, crashesPerRun: 1_000 },
);
process.send?.("ready");
