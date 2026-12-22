import { type ChildProcess, fork } from "node:child_process";
import { once } from "node:events";
import { afterAll, beforeAll, expect, test } from "vitest";
import { engineTest, numbers, pause, until } from "./setup";

const t = engineTest();
beforeAll(async () => {
  await t.findUrl();
  await t.database().$executeRaw`
    CREATE TABLE sent (id serial, key text, n int, app text)`;
});

const children = new Set<ChildProcess>();
afterAll(() => {
  for (const child of children) child.kill("SIGKILL");
});

/** Starts a worker in a program of its own, and waits until it runs. */
async function startWorker(turnedAround: boolean): Promise<ChildProcess> {
  const child = fork(
    "tests/engine/crash-worker.ts",
    [t.databaseUrl(), String(turnedAround)],
    { execArgv: ["--import", "tsx"] },
  );
  children.add(child);
  child.once("exit", () => children.delete(child));
  await once(child, "message");
  return child;
}

const n = (step: string) => ({ n: `@<${step}.n>@` });
const makeWorkflow = async (send: "ask" | "safe") =>
  t.workflow(
    await t.workspace(),
    [
      ["cheap", "pass", n("begin")],
      ["read", "sort", n("cheap")],
      ["first", send, n("begin")],
      ["between", "pass", n("first")],
      ["second", send, n("between")],
    ],
    [
      "begin > cheap",
      "cheap > read",
      "read:even > first",
      "read:odd > first",
      "first > between",
      "between > second",
    ],
    { runsAtOnce: 3 },
  );

test("killed at random moments, no worker repeats or loses a saved send", async () => {
  const asks = await makeWorkflow("ask");
  const resends = await makeWorkflow("safe");
  const items = numbers(60);
  const asking: string[] = [];
  const resending: string[] = [];
  const add = async () => {
    asking.push(...(await t.start(asks, items, 3)));
    resending.push(...(await t.start(resends, items, 1)));
  };

  let kills = 0;
  for (let round = 0; round < 14; round += 1) {
    await add();
    // Every other worker has changed code for the cheap steps.
    const worker = await startWorker(round % 2 === 1);
    await pause(20 + Math.random() * 180);
    worker.kill("SIGKILL");
    await once(worker, "exit");
    kills += 1;
  }
  const last = await startWorker(false);
  await t.settled([...asking, ...resending]);
  last.kill("SIGKILL");

  const counts = await t.database().$queryRaw<
    { runId: string; app: string; keys: number; most: number }[]
  >`
    SELECT split_part(key, ':', 1) AS "runId", app,
      count(*)::int AS keys, max(times)::int AS most
    FROM (SELECT key, app, count(*) AS times FROM sent GROUP BY key, app) s
    GROUP BY 1, 2`;
  const of = (runId: string) => counts.find((count) => count.runId === runId);

  let paused = 0;
  let mostUnsure = 0;
  for (const id of asking) {
    const { status } = await t.run(id);
    const steps = await t.steps(id);
    const unsure = steps.filter(({ status }) => status === "waiting").length;
    const done = steps.filter(
      (step) => step.itemIndex >= 0 && step.status === "succeeded",
    ).length;
    // Nothing was ever sent twice, and whatever is saved as sent was sent.
    expect(of(id)?.most ?? 1).toBe(1);
    expect(of(id)?.keys ?? 0).toBeGreaterThanOrEqual(done);
    expect(of(id)?.keys ?? 0).toBeLessThanOrEqual(done + unsure);
    if (status === "paused") {
      paused += 1;
      expect(unsure).toBeGreaterThan(0);
      expect(unsure).toBeLessThanOrEqual(10);
      mostUnsure = Math.max(mostUnsure, unsure);
    } else {
      expect(status).toBe("succeeded");
      expect(of(id)?.keys).toBe(120);
    }
  }
  for (const id of resending) {
    expect((await t.run(id)).status).toBe("succeeded");
    // Some were sent again with the same key, which the app ignores.
    expect(of(id)?.keys).toBe(120);
  }
  console.log(
    `${kills} kills, ${asking.length + resending.length} runs, ${paused} paused for a person with at most ${mostUnsure} items in doubt`,
  );
  expect(paused).toBeGreaterThan(0);
}, 90_000);

test("a frozen worker that wakes up later writes and sends nothing more", async () => {
  const w = await makeWorkflow("safe");
  const frozen = await startWorker(false);
  const [id = ""] = await t.start(w, numbers(100));
  const sent = async () => {
    const [row] = await t.database().$queryRaw<{ count: number }[]>`
      SELECT count(*)::int AS count FROM sent
      WHERE starts_with(key, ${id})`;
    return row?.count ?? 0;
  };
  await until(async () => (await sent()) > 30);
  frozen.kill("SIGSTOP");

  const other = await startWorker(true);
  await t.settled([id]);
  other.kill("SIGKILL");
  await once(other, "exit");
  const before = { run: await t.run(id), steps: await t.steps(id) };
  expect(before.run.status).toBe("succeeded");
  const sentBefore = await sent();

  frozen.kill("SIGCONT");
  await pause(1_000);
  frozen.kill("SIGKILL");
  expect({ run: await t.run(id), steps: await t.steps(id) }).toEqual(before);
  // Only the group that was already on its way can still arrive.
  expect((await sent()) - sentBefore).toBeLessThanOrEqual(10);
}, 30_000);
