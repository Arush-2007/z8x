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

  const countSent = async () => {
    const [row] = await t.database().$queryRaw<{ count: number }[]>`
      SELECT count(*)::int AS count FROM sent`;
    return row?.count ?? 0;
  };
  let kills = 0;
  for (let round = 0; round < 14; round += 1) {
    await add();
    // Every other worker has changed code for the cheap steps.
    const worker = await startWorker(round % 2 === 1);
    // While it sends: as soon as something new has arrived, and not on a timer.
    const before = await countSent();
    await until(async () => (await countSent()) > before);
    await pause(Math.random() * 40);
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
  // Otherwise the test did not reach what it is about.
  expect(paused).toBeGreaterThan(0);
}, 90_000);

test("killed around a split, a run is still split once", async () => {
  const ITEMS = 25;
  const w = await t.workflow(
    await t.workspace(),
    [
      ["apart", "split", n("begin")],
      ["each", "safe", n("apart")],
      ["beside", "safe", n("begin")],
    ],
    ["begin > apart", "apart > each", "begin > beside"],
    { runsAtOnce: 5 },
  );
  const parents: string[] = [];
  const ended = () =>
    t.database().run.count({
      where: { id: { in: parents }, status: "succeeded" },
    });
  for (let round = 0; round < 6; round += 1) {
    parents.push(...(await t.start(w, numbers(ITEMS), 2)));
    // Every other worker would turn the items around, if it split them again.
    const worker = await startWorker(round % 2 === 1);
    const before = await ended();
    // At a random moment of the statement that ends one of them.
    await until(async () => (await ended()) > before);
    worker.kill("SIGKILL");
    await once(worker, "exit");
  }
  const last = await startWorker(false);
  await until(async () => (await ended()) === parents.length);
  const where = { parentRunId: { in: parents } };
  await until(
    async () =>
      (await t.database().run.count({
        where: { ...where, status: "succeeded" },
      })) ===
      parents.length * ITEMS,
  );
  last.kill("SIGKILL");

  const parts = await t.database().run.findMany({ where });
  expect(parts).toHaveLength(parents.length * ITEMS);
  const sent = await t.database().$queryRaw<{ runId: string; n: number }[]>`
    SELECT DISTINCT split_part(key, ':', 1) AS "runId", n FROM sent`;
  for (const { id, triggerData } of parts) {
    // Each sent its own item, and nothing else.
    expect(sent.filter(({ runId }) => runId === id)).toEqual([
      { runId: id, n: (triggerData as { n: number }[])[0]?.n },
    ]);
  }
}, 60_000);

test("frozen workers that wake up later write and send nothing more", async () => {
  const w = await makeWorkflow("safe");
  const others = await Promise.all([1, 2, 3].map(() => makeWorkflow("safe")));
  // Several, so that some freeze while they send and some while they claim.
  const frozen = await Promise.all([1, 2].map(() => startWorker(false)));
  const ids: string[] = [];
  for (const workflow of [w, ...others]) {
    ids.push(...(await t.start(workflow, numbers(100), 5)));
  }
  const sent = async () => {
    const [row] = await t.database().$queryRaw<{ count: number }[]>`
      SELECT count(*)::int AS count FROM sent
      WHERE split_part(key, ':', 1) = ANY(${ids})`;
    return row?.count ?? 0;
  };
  await until(async () => (await sent()) > 300);
  const held = await t
    .database()
    .run.count({ where: { id: { in: ids }, status: "running" } });
  for (const worker of frozen) worker.kill("SIGSTOP");

  const other = await startWorker(true);
  await t.settled(ids);
  other.kill("SIGKILL");
  await once(other, "exit");
  const everything = async () =>
    Promise.all(ids.map(async (id) => [await t.run(id), await t.steps(id)]));
  const before = await everything();
  const sentBefore = await sent();
  for (const id of ids) expect((await t.run(id)).status).toBe("succeeded");

  for (const worker of frozen) worker.kill("SIGCONT");
  await pause(1_000);
  for (const worker of frozen) worker.kill("SIGKILL");
  expect(await everything()).toEqual(before);
  // Only a group that was already on its way can still arrive.
  expect((await sent()) - sentBefore).toBeLessThanOrEqual(held * 10);
}, 30_000);
