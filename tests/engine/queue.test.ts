import { connectDatabase } from "@z8x/adapters/postgres";
import { CLAIM_LOCK, postgresRunStore } from "@z8x/adapters/postgres/runs";
import type { ClaimedRun, RunSave } from "@z8x/core/contracts";
import pg from "pg";
import { afterEach, beforeAll, beforeEach, expect, test, vi } from "vitest";
import {
  engineTest,
  numbers,
  pause,
  phoneLine,
  sentNumber,
  testNodes,
  until,
} from "./setup";

const t = engineTest();
beforeAll(t.findUrl);

let workers: { stop(): void; finished: Promise<void> }[] = [];
const work = (...args: Parameters<typeof t.worker>) => {
  const worker = t.worker(...args);
  workers.push(worker);
  return worker;
};
const stopAll = async () => {
  for (const worker of workers) worker.stop();
  await Promise.all(workers.map(({ finished }) => finished));
  workers = [];
};
afterEach(async () => {
  await stopAll();
  vi.restoreAllMocks();
});
beforeEach(async () => {
  await t.database().run.deleteMany();
});

const settings = {
  workerId: "one",
  atMost: 20,
  runsAtOncePerWorkspace: 5,
  runsAtOncePerWorkflow: 1,
  claimForMs: 30_000,
};
const nothing: RunSave = {
  steps: [],
  inFlight: null,
  remember: [],
  changes: [],
  costUsd: 0,
  activeMs: 0,
};
const passes = [["pass", "pass", { n: "@<begin.n>@" }]] as never;
const sends = [["send", "ask", { n: "@<begin.n>@" }]] as never;
const ids = (runs: ClaimedRun[]) => runs.map(({ runId }) => runId);

test("claims only what is due, and what the limits leave room for", async () => {
  const { runs } = t.adapters();
  const workspace = await t.workspace();
  const workflows = await Promise.all(
    Array.from({ length: 7 }, () =>
      t.workflow(workspace, passes, ["begin > pass"]),
    ),
  );
  const [first] = workflows as [(typeof workflows)[number]];
  const [later = "", next = ""] = await t.start(first, [], 2);
  await t.database().run.update({
    where: { id: later },
    data: { wakeAt: new Date(Date.now() + 60_000), status: "waiting" },
  });

  expect(ids(await runs.claimRuns(settings))).toEqual([next]);
  // One at a time for each workflow.
  await t.start(first, [], 3);
  expect(await runs.claimRuns(settings)).toEqual([]);

  // Five at a time for each workspace, and one is running.
  for (const workflow of workflows.slice(1)) await t.start(workflow);
  expect(await runs.claimRuns(settings)).toHaveLength(4);
  expect(await runs.claimRuns(settings)).toEqual([]);

  // A run that waits or is paused takes no room.
  await t.database().run.update({
    where: { id: next },
    data: { status: "paused", claimedBy: null },
  });
  expect(await runs.claimRuns(settings)).toHaveLength(1);

  // A run whose time has come is claimed like a queued one.
  await t.database().run.updateMany({
    where: { status: "running" },
    data: { status: "succeeded" },
  });
  await t.database().run.updateMany({
    where: { status: "queued" },
    data: { status: "stopped" },
  });
  await t.database().run.update({
    where: { id: later },
    data: { wakeAt: new Date() },
  });
  expect(ids(await runs.claimRuns(settings))).toEqual([later]);
});

test("a workflow may allow more than one run of itself", async () => {
  const w = await t.workflow(await t.workspace(), passes, ["begin > pass"], {
    runsAtOnce: 3,
  });
  await t.start(w, [], 5);
  expect(await t.adapters().runs.claimRuns(settings)).toHaveLength(3);
});

test("workspaces take turns", async () => {
  const { runs } = t.adapters();
  const start = async (count: number) => {
    const workspaceId = await t.workspace();
    const w = await t.workflow(workspaceId, passes, ["begin > pass"], {
      runsAtOnce: 50,
    });
    await t.start(w, [], count);
    return workspaceId;
  };
  const busy = await start(30);
  const quiet = await start(2);
  const claimed = await runs.claimRuns({ ...settings, atMost: 4 });
  const count = (id: string) =>
    claimed.filter(({ workspaceId }) => workspaceId === id).length;
  expect([count(busy), count(quiet)]).toEqual([2, 2]);
});

test("claims made at the same moment never pass a limit or share a run", async () => {
  const w = await t.workflow(await t.workspace(), passes, ["begin > pass"], {
    runsAtOnce: 50,
  });
  await t.start(w, [], 30);
  const stores = Array.from({ length: 6 }, () => t.adapters().runs);
  const claimed = await Promise.all(
    stores.map((runs, at) =>
      runs.claimRuns({ ...settings, workerId: `w${at}` }),
    ),
  );
  expect(claimed.flat()).toHaveLength(5);
  expect(new Set(ids(claimed.flat())).size).toBe(5);
});

test("only the worker that holds a run can read or save it", async () => {
  const { runs } = t.adapters();
  const w = await t.workflow(await t.workspace(), passes, ["begin > pass"]);
  const [id = ""] = await t.start(w);
  const [claim] = await runs.claimRuns(settings);
  if (!claim) throw new Error("Nothing was claimed");
  const step = {
    stepId: "pass",
    itemIndex: -1,
    status: "succeeded" as const,
    output: null,
    origins: null,
    branches: null,
    attempts: 1,
    error: null,
    failedSettings: null,
    startedAt: new Date(),
    finishedAt: new Date(),
  };
  const save = {
    ...nothing,
    steps: [step],
    remember: [{ stepId: "pass", keys: ["a"] }],
    changes: [{ resource: "r", place: "p", value: 1 }],
    costUsd: 1,
  };
  const others = [
    { ...claim, workerId: "two" },
    { ...claim, workspaceId: await t.workspace() },
  ];
  for (const other of others) {
    expect(
      await runs.loadRun(other, { withWorkflow: true, withOutputs: true }),
    ).toBeNull();
    for (const answer of [
      await runs.saveResults(other, save, { claimForMs: 1 }),
      await runs.finishRun(other, save, { status: "succeeded", split: [] }),
    ]) {
      expect(answer.held).toBe(false);
    }
  }
  expect(await t.steps(id)).toEqual([]);
  const where = { workspaceId: w.workspaceId };
  expect(await t.database().rememberedItem.count({ where })).toBe(0);
  expect(await t.database().ownChange.count({ where })).toBe(0);
  expect(await t.database().usage.count({ where })).toBe(0);

  // The holder can, and a finished step stays as it was saved.
  const next = { claimForMs: 30_000 };
  expect((await runs.saveResults(claim, save, next)).held).toBe(true);
  const changed = { ...step, status: "failed" as const };
  await runs.saveResults(claim, { ...nothing, steps: [changed] }, next);
  expect((await t.steps(id))[0]?.status).toBe("succeeded");
});

test("workers claim one after another", async () => {
  const { runs } = t.adapters();
  const w = await t.workflow(await t.workspace(), passes, ["begin > pass"]);
  await t.start(w);
  const other = new pg.Client({ connectionString: t.databaseUrl() });
  await other.connect();
  await other.query("BEGIN");
  await other.query("SELECT pg_advisory_xact_lock($1)", [CLAIM_LOCK]);

  let isDone = false;
  const claiming = runs.claimRuns(settings).then((claimed) => {
    isDone = true;
    return claimed;
  });
  await pause(300);
  expect(isDone).toBe(false);
  await other.query("COMMIT");
  await other.end();
  expect(await claiming).toHaveLength(1);
});

test("a worker that freezes while it claims does not stop the others", async () => {
  const w = await t.workflow(await t.workspace(), passes, ["begin > pass"]);
  await t.start(w);
  const line = await phoneLine(t.databaseUrl());
  // It asks for the lock, and is never heard from again.
  line.cutAfter("pg_advisory_xact_lock");
  const database = connectDatabase(line.url);
  const frozen = postgresRunStore(database, line.url)
    .claimRuns({ ...settings, workerId: "frozen" })
    .catch(() => {});
  await until(line.isCut);
  await pause(100);

  const startedAt = Date.now();
  expect(await t.adapters().runs.claimRuns(settings)).toHaveLength(1);
  const waited = Date.now() - startedAt;
  expect(waited).toBeGreaterThan(1_000);
  expect(waited).toBeLessThan(4_000);
  line.close();
  await frozen;
  await database.$disconnect();
});

test("connections that go silent are replaced", async () => {
  vi.spyOn(console, "error").mockImplementation(() => {});
  const line = await phoneLine(t.databaseUrl());
  const database = connectDatabase(line.url);
  // Fill the pool, because each dead connection would cost another wait.
  await Promise.all(
    Array.from(
      { length: 8 },
      () => database.$queryRaw`SELECT pg_sleep(0.05)::text`,
    ),
  );
  line.cutNow();
  const startedAt = Date.now();
  await expect(database.$queryRaw`SELECT 1`).rejects.toThrow();
  expect(Date.now() - startedAt).toBeLessThan(12_000);

  const again = Date.now();
  await Promise.all(
    Array.from({ length: 8 }, () => database.$queryRaw`SELECT 1`),
  );
  expect(Date.now() - again).toBeLessThan(1_000);
  line.close();
  await database.$disconnect();
}, 20_000);

test("runs of a stopped workflow are held, also the ones that have begun", async () => {
  const { runs } = t.adapters();
  const paused = await t.workspace();
  const unpaid = await t.workspace();
  const make = (workspace: string, isPrivate = false) =>
    t.workflow(workspace, passes, ["begin > pass"], {
      runsAtOnce: 5,
      isPrivate,
    });
  const [a, b, tried] = [
    await make(paused),
    await make(unpaid),
    await make(unpaid, true),
  ];
  for (const w of [a, b]) {
    const [asleep = "", crashed = ""] = await t.start(w, [], 3);
    const update = (id: string, data: object) =>
      t.database().run.update({
        where: { id },
        data: { startedAt: new Date(), ...data },
      });
    await update(asleep, { status: "waiting" });
    // Its worker is gone, so nobody has it.
    await update(crashed, {
      status: "running",
      claimExpiresAt: new Date(Date.now() - 1_000),
    });
  }
  const tests = await t.start(tried, [], 2);
  await t.database().workflow.update({
    where: { id: a.workflowId },
    data: { pausedAt: new Date(), pauseReason: "person" },
  });
  const setPaid = (paidUntil: Date) =>
    t
      .database()
      .workspace.update({ where: { id: unpaid }, data: { paidUntil } });
  await setPaid(new Date(Date.now() - 1_000));

  expect(ids(await runs.claimRuns(settings)).toSorted()).toEqual(
    tests.toSorted(),
  );
  // The held ones took no place, and wait where they were.
  expect(await runs.claimRuns(settings)).toEqual([]);
  expect(await t.database().run.count({ where: { status: "queued" } })).toBe(2);

  await t.database().workflow.update({
    where: { id: a.workflowId },
    data: { pausedAt: null, pauseReason: null },
  });
  await setPaid(new Date(Date.now() + 60_000));
  expect(await runs.claimRuns(settings)).toHaveLength(6);
});

test("a send that takes longer than the claim keeps its run", async () => {
  const w = await t.workflow(await t.workspace(), sends, ["begin > send"]);
  let sent = 0;
  const options = {
    settings: { claimForMs: 600, saveEveryMs: 100, lookEveryMs: 50 },
    answer: async () => {
      sent += 1;
      await pause(2_000);
      return undefined;
    },
  };
  work(options);
  work(options);
  const [id = ""] = await t.start(w, numbers(3));
  await t.settled([id]);
  expect((await t.run(id)).status).toBe("succeeded");
  expect(sent).toBe(3);
});

test("a worker checks its claim before it sends, if it was frozen", async () => {
  const w = await t.workflow(
    await t.workspace(),
    [["send", "slow", { n: "@<begin.n>@" }]],
    ["begin > send"],
  );
  const attempt = async (isTaken: boolean) => {
    let sent = 0;
    let thaw = () => {};
    let isFrozen = false;
    const worker = work({
      // Nothing renews the claim, as if the whole program stood still.
      settings: { claimForMs: 200, saveEveryMs: 60_000, lookEveryMs: 60_000 },
      nodes: testNodes({
        beforeSlowSends: () => {
          isFrozen = true;
          return new Promise((resolve) => {
            thaw = resolve;
          });
        },
      }),
      answer: () => {
        sent += 1;
        return undefined;
      },
    });
    const [id = ""] = await t.start(w, numbers(2));
    await until(() => isFrozen);
    if (isTaken) {
      await t.database().run.update({
        where: { id },
        data: { claimedBy: "another worker" },
      });
    }
    await pause(300);
    thaw();
    worker.stop();
    await worker.finished;
    return { sent, status: (await t.run(id)).status };
  };
  expect(await attempt(true)).toEqual({ sent: 0, status: "running" });
  // Nobody took it, so the claim is renewed and the work goes on.
  await t.database().run.deleteMany();
  expect((await attempt(false)).sent).toBe(2);
});

test("a new run wakes the worker at once", async () => {
  const w = await t.workflow(await t.workspace(), passes, ["begin > pass"]);
  work({ settings: { lookEveryMs: 60_000 } });
  await pause(300);
  const startedAt = Date.now();
  await t.settled(await t.start(w));
  expect(Date.now() - startedAt).toBeLessThan(1_000);
});

test("two workers together never run anything twice", async () => {
  const workspaces = await Promise.all([1, 2, 3].map(() => t.workspace()));
  const sent: string[] = [];
  const options = {
    answer: async (request: { body?: unknown }) => {
      sent.push((request.body as { key: string }).key);
      await pause(Math.random() * 5);
      return undefined;
    },
  };
  work(options);
  work(options);
  const started: string[] = [];
  for (const workspace of workspaces) {
    const w = await t.workflow(workspace, sends, ["begin > send"], {
      runsAtOnce: 4,
    });
    started.push(...(await t.start(w, numbers(3), 40)));
  }
  await t.settled(started);
  expect(sent).toHaveLength(360);
  expect(new Set(sent).size).toBe(360);
  expect(await t.database().run.count({ where: { status: "succeeded" } })).toBe(
    120,
  );
});

test("2,000 runs of one workspace do not hold up another", async () => {
  const slow = await t.workflow(await t.workspace(), sends, ["begin > send"], {
    runsAtOnce: 50,
  });
  const quick = await t.workflow(await t.workspace(), sends, ["begin > send"]);
  await t.start(slow, [{ n: 1 }], 2_000);
  work({
    answer: async (request) => {
      if (sentNumber(request) === 1) await pause(50);
      return undefined;
    },
  });
  await pause(500);
  const [id = ""] = await t.start(quick, [{ n: 2 }]);
  await until(async () => (await t.run(id)).startedAt !== null);
  const { createdAt, startedAt } = await t.run(id);
  const waited = (startedAt?.getTime() ?? 0) - createdAt.getTime();
  console.log(`With 2,000 runs waiting, another workspace waited ${waited} ms`);
  expect(waited).toBeLessThan(1_000);
  await t.database().run.updateMany({
    where: { status: "queued" },
    data: { status: "stopped" },
  });
});

test("a worker that lost its run writes and sends nothing more", async () => {
  const w = await t.workflow(await t.workspace(), sends, ["begin > send"]);
  const sent: number[] = [];
  let thaw = () => {};
  const frozen = new Promise<void>((resolve) => {
    thaw = resolve;
  });
  const old = work({
    settings: { saveEveryMs: 60_000 },
    answer: async (request) => {
      sent.push(sentNumber(request));
      if (sentNumber(request) === 10) await frozen;
      return undefined;
    },
  });
  const [id = ""] = await t.start(w, numbers(30));
  await until(() => sent.includes(10));
  await t.database().run.update({
    where: { id },
    data: { claimedBy: "another worker" },
  });
  const before = { run: await t.run(id), steps: await t.steps(id) };
  thaw();
  old.stop();
  await old.finished;
  expect(sent).toHaveLength(20);
  expect({ run: await t.run(id), steps: await t.steps(id) }).toEqual(before);
});

test("a worker that takes back its own run never runs it twice at once", async () => {
  const w = await t.workflow(await t.workspace(), sends, ["begin > send"]);
  let now = 0;
  let most = 0;
  const sent: number[] = [];
  work({
    // The claim runs out all the time, because it is never renewed in between.
    settings: { claimForMs: 1, saveEveryMs: 60_000, lookEveryMs: 5 },
    answer: async (request) => {
      if (sentNumber(request) % 10 === 0) now += 1;
      most = Math.max(most, now);
      await pause(40);
      sent.push(sentNumber(request));
      if (sentNumber(request) % 10 === 0) now -= 1;
      return undefined;
    },
  });
  const [id = ""] = await t.start(w, numbers(40));
  await t.settled([id]);
  await stopAll();
  expect((await t.run(id)).status).toBe("succeeded");
  expect(most).toBe(1);
  expect(sent).toHaveLength(40);
});

test("on shutdown, the next worker goes on where this one stopped", async () => {
  const w = await t.workflow(
    await t.workspace(),
    [
      ["read", "rows", { count: "60", size: "1" }],
      ["cheap", "pass", { n: "@<read.n>@" }],
      ["send", "ask", { n: "@<cheap.n>@" }],
    ],
    ["begin > read", "read > cheap", "cheap > send"],
  );
  const sent: number[] = [];
  const answer = async (request: Parameters<typeof sentNumber>[0]) => {
    if (request.method === "GET") return undefined;
    await pause(5);
    sent.push(sentNumber(request));
    return undefined;
  };
  const first = work({ answer });
  const [id = ""] = await t.start(w);
  await until(() => sent.length >= 15);
  first.stop();
  await first.finished;
  const handedOver = sent.length;
  expect(handedOver).toBeLessThan(60);
  expect(handedOver % 10).toBe(0);
  expect(await t.run(id)).toMatchObject({
    status: "queued",
    claimedBy: null,
    inFlight: null,
  });

  // The new version of the cheap node gives its items in another order.
  work({ answer, nodes: testNodes({ turnedAround: true }) });
  await t.settled([id]);
  expect((await t.run(id)).status).toBe("succeeded");
  expect(sent.toSorted((a, b) => a - b)).toEqual(numbers(60).map(({ n }) => n));
});

test("a resumed run sends every item the way it went before", async () => {
  const w = await t.workflow(
    await t.workspace(),
    [
      // Nothing refers to `sort`, so only a sample of its output is saved.
      ["sort", "sort", { n: "@<begin.n>@" }],
      ["even", "one-by-one", { n: "@<begin.n>@" }],
      ["odd", "one-by-one", { n: "@<begin.n>@" }],
    ],
    ["begin > sort", "sort:even > even", "sort:odd > odd"],
  );
  const sent: string[] = [];
  const answer = async (request: { url: string; body?: unknown }) => {
    await pause(3);
    sent.push((request.body as { key: string; n: number }).key);
    return undefined;
  };
  const first = work({ answer });
  const [id = ""] = await t.start(w, numbers(50));
  await until(() => sent.length >= 5);
  first.stop();
  await first.finished;
  expect(sent.length).toBeLessThan(25);
  const sort = (await t.steps(id)).find(({ nodeId }) => nodeId === "sort");
  expect(sort?.output).toMatchObject({ kind: "sample", count: 50 });

  work({ answer, nodes: testNodes({ turnedAround: true }) });
  await t.settled([id]);
  expect((await t.run(id)).status).toBe("succeeded");
  const steps = await t.steps(id);
  for (const [nodeId, rest] of [
    ["even", 0],
    ["odd", 1],
  ] as const) {
    const rows = steps
      .filter((step) => step.nodeId === nodeId && step.itemIndex >= 0)
      .flatMap(({ output }) => (output as { items: { n: number }[] }).items);
    expect(rows.map(({ n }) => n).toSorted((a, b) => a - b)).toEqual(
      numbers(50)
        .map(({ n }) => n)
        .filter((n) => n % 2 === rest),
    );
  }
  expect(new Set(sent).size).toBe(50);
  expect(sent).toHaveLength(50);
});

test("keeps going while the database is away for a moment", async () => {
  const w = await t.workflow(await t.workspace(), sends, ["begin > send"]);
  const adapters = t.adapters(() => undefined);
  const { saveResults } = adapters.runs;
  let failures = 0;
  adapters.runs.saveResults = async (...args) => {
    if (failures < 3) {
      failures += 1;
      throw new Error("The database is away");
    }
    return saveResults(...args);
  };
  work({ adapters });
  const [id = ""] = await t.start(w, numbers(12));
  await t.settled([id]);
  expect(failures).toBe(3);
  expect((await t.run(id)).status).toBe("succeeded");
});

test("starts and stops cleanly without a database", async () => {
  const errors = vi.spyOn(console, "error").mockImplementation(() => {});
  const { connectAdapters } = await import("@z8x/adapters");
  const { adapters, close } = connectAdapters({
    DATABASE_URL: "postgresql://nobody@127.0.0.1:1/nothing",
    BETTER_AUTH_URL: "http://localhost:3000",
  });
  const worker = work({ adapters, settings: { lookEveryMs: 20 } });
  await pause(200);
  worker.stop();
  await worker.finished;
  await close();
  expect(errors).toHaveBeenCalledTimes(1);
});
