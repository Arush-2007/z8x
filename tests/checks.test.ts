import { triggerStore } from "@z8x/adapters/postgres";
import type { Json, SealedConnection } from "@z8x/core/contracts";
import { limits } from "@z8x/core/limits";
import {
  BusyError,
  SignInExpiredError,
  TemporaryError,
} from "@z8x/core/node-format";
import { beforeEach, expect, test, vi } from "vitest";
import { Prisma } from "../packages/adapters/postgres/generated/client";
import { testDatabase } from "./database";
import {
  eventually,
  lookNow,
  makeConnection,
  makeWorkspace,
  publish,
  runsOf,
  type Scope,
  type Sheets,
  type Step,
  sheetNode,
  startLoop,
  testNodes,
} from "./trigger-setup";

const database = testDatabase();

const sheets: Sheets = {};
const look = vi.fn(() => sheets);
const nodes = testNodes(sheetNode(look));

beforeEach(async () => {
  // Leaves no due checks behind for the next test.
  await database().trigger.deleteMany();
  await database().check.deleteMany();
  look.mockReset().mockImplementation(() => structuredClone(sheets));
});

let made = 0;

/** A new sheet with one tab and one filled cell, in a workspace of its own. */
async function makeSheet(data = {}) {
  const workspaceId = await makeWorkspace(database(), data);
  const connectionId = await makeConnection(database(), workspaceId);
  const sheet = `sheet-${++made}`;
  const tabs: Record<string, Record<string, Json>> = { A: { B1: "old" } };
  sheets[sheet] = tabs;
  const resource = `test-sheet:${sheet}`;
  const step = (tab = "A"): Step => ({
    type: "test-sheet",
    connectionId,
    settings: { sheet, tab },
  });
  return {
    workspaceId,
    connectionId,
    tabs,
    resource,
    step,
    publish: (
      steps: Record<string, Step> = { sheet: step() },
      workflowId?: string,
    ) => publish(database(), { workspaceId, workflowId }, steps, { nodes }),
    look: () => lookNow(database(), resource),
    write(cells: Record<string, Json>, tab = "A") {
      tabs[tab] = { ...tabs[tab], ...cells };
    },
    row: () => database().check.findFirstOrThrow({ where: { resource } }),
  };
}

/** Saves what a run of this workflow wrote, as the engine does. */
async function ownChange(
  { workspaceId, workflowId, versionId }: Scope & { versionId: string },
  resource: string,
  cells: Record<string, Json>,
  depth = 0,
) {
  const run = await database().run.create({
    data: {
      workspaceId,
      workflowId,
      workflowVersionId: versionId,
      startNode: "sheet",
      triggerData: [],
      duplicateKey: `writer-${Math.random()}`,
      status: "succeeded",
      depth,
    },
  });
  await database().ownChange.createMany({
    data: Object.entries(cells).map(([cell, value]) => ({
      workspaceId,
      workflowId,
      runId: run.id,
      resource,
      place: `A!${cell}`,
      value: value ?? "",
      depth,
    })),
  });
}

/** The runs that the trigger started. */
const started = async (scope: Scope) =>
  (await runsOf(database(), scope)).filter(
    ({ duplicateKey }) => !duplicateKey?.startsWith("writer-"),
  );

const notUsed = async () => {
  throw new Error("Not used here");
};

test("the first look starts nothing, and changes seen together make one run", async () => {
  const sheet = await makeSheet();
  const scope = await sheet.publish();
  startLoop(database(), nodes);
  await sheet.look();
  expect(await started(scope)).toEqual([]);

  sheet.write({ B2: "Asha", C2: 500, B3: "Ravi" });
  await sheet.look();
  expect(await started(scope)).toMatchObject([
    {
      startNode: "sheet",
      depth: 0,
      triggerData: [
        { row: "2", cells: { B2: "Asha", C2: 500 } },
        { row: "3", cells: { B3: "Ravi" } },
      ],
    },
  ]);

  // Nothing has changed since.
  await sheet.look();
  expect(await started(scope)).toHaveLength(1);
});

test("a cell that changes back and forth starts a run every time", async () => {
  const sheet = await makeSheet();
  const scope = await sheet.publish();
  startLoop(database(), nodes);
  await sheet.look();
  for (const value of ["New", "Called", "New", "Called"]) {
    sheet.write({ B2: value });
    await sheet.look();
  }
  const runs = await started(scope);
  expect(
    runs.map((run) => (run.triggerData as { cells: Json }[])[0]?.cells),
  ).toEqual(["New", "Called", "New", "Called"].map((B2) => ({ B2 })));
  // The loop looks once a second, so four looks take more than four of the usual
  // five, and a busy computer may need one more.
}, 15_000);

test("ten triggers of several workflows share one check and one look", async () => {
  const sheet = await makeSheet();
  const scopes: Scope[] = [];
  for (let n = 0; n < 5; n++) {
    scopes.push(
      await sheet.publish({ first: sheet.step(), second: sheet.step() }),
    );
  }
  expect(await database().check.count()).toBe(1);

  startLoop(database(), nodes);
  await sheet.look();
  look.mockClear();
  sheet.write({ B2: "new" });
  await sheet.look();
  expect(look).toHaveBeenCalledTimes(1);
  for (const scope of scopes) {
    const runs = await started(scope);
    expect(runs.map(({ startNode }) => startNode).sort()).toEqual([
      "first",
      "second",
    ]);
  }
});

test("a new trigger on another tab first records what is there", async () => {
  const sheet = await makeSheet();
  sheet.tabs.B = { B1: "was there" };
  const first = await sheet.publish();
  startLoop(database(), nodes);
  await sheet.look();
  const second = await sheet.publish({ sheet: sheet.step("B") });
  await sheet.look();
  expect(await started(second)).toEqual([]);

  sheet.write({ B2: "new" }, "B");
  await sheet.look();
  expect(await started(second)).toHaveLength(1);
  expect(await started(first)).toEqual([]);
});

test.for(["saved", "failed"])(
  "a trigger published during a look that is then %s is looked at right after it",
  async (end) => {
    const sheet = await makeSheet();
    await sheet.publish();
    const store = triggerStore(database());
    const [claim] = await store.claimChecks({
      workerId: "busy",
      atMost: 5,
      atMostPerConnection: 2,
      claimForMs: 60_000,
    });
    if (!claim) throw new Error("Not claimed");
    await sheet.publish({ sheet: sheet.step("B") });

    const nextCheckInMs = 5 * 60_000;
    if (end === "saved") {
      const saved = await store.saveCheck(claim, {
        snapshot: {},
        problem: null,
        calls: 1,
        nextCheckInMs,
        stoppedLoops: [],
        runs: [],
      });
      expect(saved).toBe(true);
    } else {
      const error = { kind: "temporary", message: "busy" } as const;
      await store.failCheck(claim, { error, nextCheckInMs });
    }
    const row = await sheet.row();
    expect(row.claimedBy).toBeNull();
    expect(row.nextCheckAt.getTime()).toBeLessThanOrEqual(Date.now());
  },
);

test("a workflow is not started by its own change, but another one is, one round deeper", async () => {
  const sheet = await makeSheet();
  const writer = await sheet.publish();
  const other = await sheet.publish();
  startLoop(database(), nodes);
  await sheet.look();

  sheet.write({ B2: "paid", C2: 500 });
  await ownChange(writer, sheet.resource, { B2: "paid", C2: 500 }, 1);
  await sheet.look();
  expect(await started(writer)).toEqual([]);
  expect(await started(other)).toMatchObject([{ depth: 2 }]);
});

test("a row that a person changed as well starts the workflow one round deeper", async () => {
  const sheet = await makeSheet();
  const writer = await sheet.publish();
  startLoop(database(), nodes);
  await sheet.look();

  sheet.write({ B2: "paid", C2: "by a person" });
  await ownChange(writer, sheet.resource, { B2: "paid" });
  await sheet.look();
  expect(await started(writer)).toMatchObject([{ depth: 1 }]);
});

test("an old change of its own does not hide a person's later one", async () => {
  const sheet = await makeSheet();
  const writer = await sheet.publish();
  await ownChange(writer, sheet.resource, { B2: "paid" });
  await database().ownChange.updateMany({
    where: { workflowId: writer.workflowId },
    data: { createdAt: new Date(Date.now() - 60 * 60_000) },
  });
  startLoop(database(), nodes);
  await sheet.look();
  sheet.write({ B2: "paid" });
  await sheet.look();
  expect(await started(writer)).toMatchObject([{ depth: 0 }]);
});

test("a write that is being sent is known only in its own workspace", async () => {
  const [ours, theirs] = [await makeSheet(), await makeSheet()];
  await ours.publish();
  await sending(await theirs.publish());
  const { sendsUnderWay } = triggerStore(database());
  expect(await sendsUnderWay(theirs)).toHaveLength(1);
  expect(await sendsUnderWay(ours)).toEqual([]);
  // Nor by naming the account of the other one.
  const [a, b] = [ours, theirs];
  expect(await sendsUnderWay({ ...a, connectionId: b.connectionId })).toEqual(
    [],
  );
  expect(await sendsUnderWay({ ...b, connectionId: a.connectionId })).toEqual(
    [],
  );
});

/** A run whose step is sending something, as the engine saves it. */
const sending = (
  { workspaceId, workflowId, versionId }: Scope & { versionId: string },
  claimedForMs = 60_000,
) =>
  database().run.create({
    data: {
      workspaceId,
      workflowId,
      workflowVersionId: versionId,
      startNode: "sheet",
      triggerData: [],
      duplicateKey: `writer-${Math.random()}`,
      status: "running",
      claimedBy: "another worker",
      claimExpiresAt: new Date(Date.now() + claimedForMs),
      inFlight: { stepId: "sheet", itemIndexes: [0] },
    },
  });

test("a change that is seen before its write was answered counts as one's own", async () => {
  const sheet = await makeSheet();
  const writer = await sheet.publish();
  startLoop(database(), nodes);
  await sheet.look();

  const run = await sending(writer);
  sheet.write({ B2: "paid" });
  look.mockClear();
  const looked = sheet.look();
  await new Promise((resolve) => setTimeout(resolve, 2_000));
  await ownChange(writer, sheet.resource, { B2: "paid" });
  await database().run.update({
    where: { id: run.id },
    data: { status: "succeeded", inFlight: Prisma.DbNull },
  });
  await looked;
  expect(await started(writer)).toEqual([]);
  expect(look, "it waits, and does not read again").toHaveBeenCalledTimes(1);
});

test("a change is not held up by a dead worker, or by a write to another app", async () => {
  const sheet = await makeSheet();
  const scope = await sheet.publish();
  const elsewhere = await publish(
    database(),
    { workspaceId: scope.workspaceId },
    {
      sheet: {
        type: "test-schedule",
        settings: { cron: "0 0 1 1 *" },
        connectionId: await makeConnection(
          database(),
          scope.workspaceId,
          "telegram",
        ),
      },
    },
    { nodes },
  );
  startLoop(database(), nodes);
  await sheet.look();

  await sending(scope, -1);
  await sending(elsewhere);
  sheet.write({ B2: "by a person" });
  const before = Date.now();
  await sheet.look();
  expect(await started(scope)).toHaveLength(1);
  expect(Date.now() - before).toBeLessThan(5_000);
});

test("an account that watches much is looked at less often", async () => {
  const sheet = await makeSheet({ plan: "ai-own-key" });
  await sheet.publish();
  startLoop(database(), nodes);
  await sheet.look();
  const minutesToNext = async () => {
    const { nextCheckAt } = await sheet.row();
    return Math.round((nextCheckAt.getTime() - Date.now()) / 6_000) / 10;
  };
  expect(await minutesToNext()).toBe(1);

  // Two more spreadsheets, and one of them takes 74 requests.
  await database().check.createMany({
    data: [74, 15].map((callsPerLook, n) => ({
      workspaceId: sheet.workspaceId,
      connectionId: sheet.connectionId,
      resource: `${sheet.resource}-${n}`,
      callsPerLook,
      lookedAt: new Date(),
      nextCheckAt: new Date(Date.now() + 60 * 60_000),
    })),
  });
  await sheet.look();
  expect(await minutesToNext()).toBe(3);
});

test("a problem that does not stop the look is shown until it is gone", async () => {
  let problem: string | undefined = "The tab “March” no longer exists.";
  const picky = testNodes(
    sheetNode(
      () => sheets,
      () => problem,
    ),
  );
  const sheet = await makeSheet();
  await sheet.publish();
  startLoop(database(), picky);
  await sheet.look();
  expect(await sheet.row()).toMatchObject({
    failures: 0,
    error: { kind: "permanent", message: problem },
  });

  // An email about it was sent, and the next looks do not ask for another one.
  const problemToldAt = new Date();
  await database().check.updateMany({
    where: { resource: sheet.resource },
    data: { problemToldAt },
  });
  await sheet.look();
  expect(await sheet.row()).toMatchObject({ problemToldAt });
  problem = undefined;
  await sheet.look();
  expect(await sheet.row()).toMatchObject({
    failures: 0,
    error: null,
    problemToldAt: null,
  });
});

test("workflows stop starting each other after the last round", async () => {
  const warnings = vi.spyOn(console, "warn").mockImplementation(() => {});
  const sheet = await makeSheet();
  const writer = await sheet.publish();
  const other = await sheet.publish();
  startLoop(database(), nodes);
  await sheet.look();
  const last = limits.roundsOfWorkflowsStartingWorkflows;

  sheet.write({ B2: 1 });
  await ownChange(writer, sheet.resource, { B2: 1 }, last - 1);
  await sheet.look();
  expect(await started(other)).toMatchObject([{ depth: last }]);

  sheet.write({ B2: 2 });
  await ownChange(writer, sheet.resource, { B2: 2 }, last);
  await sheet.look();
  expect(await started(other)).toHaveLength(1);
  expect(warnings).toHaveBeenCalledTimes(1);
  warnings.mockRestore();
  // Saved, so that the owner gets an email about it.
  const stopped = await database().trigger.findMany({
    where: { loopStoppedAt: { not: null } },
  });
  expect(stopped).toMatchObject([{ workflowId: other.workflowId }]);
});

test("another workspace's change to the same sheet does not count as one's own", async () => {
  const sheet = await makeSheet();
  const scope = await sheet.publish();
  const stranger = await (await makeSheet()).publish();
  startLoop(database(), nodes);
  await sheet.look();
  sheet.write({ B2: "paid" });
  await ownChange(stranger, sheet.resource, { B2: "paid" }, 2);
  await sheet.look();
  expect(await started(scope)).toMatchObject([{ depth: 0 }]);
});

test("what changes while a person has paused a workflow starts nothing, also later", async () => {
  const sheet = await makeSheet();
  const scope = await sheet.publish();
  const pause = (pausedAt: Date | null) =>
    database().workflow.update({
      where: { id: scope.workflowId },
      data: { pausedAt },
    });
  startLoop(database(), nodes);
  await sheet.look();

  await pause(new Date());
  sheet.write({ B2: "while paused" });
  look.mockClear();
  await sheet.look();
  expect(look).not.toHaveBeenCalled();

  await pause(null);
  await sheet.look();
  expect(await started(scope)).toEqual([]);
  sheet.write({ B3: "after" });
  await sheet.look();
  expect(await started(scope)).toMatchObject([{ triggerData: [{ row: "3" }] }]);
});

test("what changes after ten failures or without a plan is kept", async () => {
  const sheet = await makeSheet();
  const failing = await sheet.publish();
  const going = await sheet.publish();
  await database().workflow.update({
    where: { id: failing.workflowId },
    data: { pausedAt: new Date(), pauseReason: "failures" },
  });
  startLoop(database(), nodes);
  await sheet.look();
  sheet.write({ B2: "one" });
  await sheet.look();
  expect(await started(failing)).toMatchObject([
    { status: "kept", keptBecause: "failures", triggerData: [{ row: "2" }] },
  ]);
  expect(await started(going)).toMatchObject([{ status: "queued" }]);

  await database().workspace.update({
    where: { id: sheet.workspaceId },
    data: { paidUntil: new Date(Date.now() - 1) },
  });
  sheet.write({ B3: "two" });
  await sheet.look();
  expect(await started(failing)).toHaveLength(2);
  expect(await started(going)).toMatchObject([
    { status: "queued" },
    { status: "kept", keptBecause: "unpaid", triggerData: [{ row: "3" }] },
  ]);
});

test("an expired workspace is looked at for as long as events are kept", async () => {
  const daysAgo = (days: number) => new Date(Date.now() - days * 86_400_000);
  const sheet = await makeSheet({
    paidUntil: daysAgo(limits.daysEventsAreKept - 1),
  });
  const scope = await sheet.publish();
  startLoop(database(), nodes);
  await sheet.look();
  expect(look).toHaveBeenCalledTimes(1);

  const setPaid = (paidUntil: Date) =>
    database().workspace.update({
      where: { id: sheet.workspaceId },
      data: { paidUntil },
    });
  await setPaid(daysAgo(limits.daysEventsAreKept + 1));
  sheet.write({ B2: "nobody looks" });
  await sheet.look();
  expect(look).toHaveBeenCalledTimes(1);
  expect((await sheet.row()).snapshot).toBeNull();

  // It begins anew, so a month of changes does not arrive at once.
  await setPaid(daysAgo(-30));
  await sheet.look();
  expect(await started(scope)).toEqual([]);
});

test("two workers never take the same check, and at most two per connection", async () => {
  const sheet = await makeSheet();
  await sheet.publish(
    Object.fromEntries(
      Array.from({ length: 6 }, (_, n) => [
        `s${n}`,
        { ...sheet.step(), settings: { sheet: `many-${n}`, tab: "A" } },
      ]),
    ),
  );
  const store = triggerStore(database());
  const claim = (workerId: string) =>
    store.claimChecks({
      workerId,
      atMost: 5,
      atMostPerConnection: 2,
      claimForMs: 60_000,
    });
  const claimed = (await Promise.all(["a", "b", "c", "d"].map(claim))).flat();
  expect(claimed).toHaveLength(2);
  expect(new Set(claimed.map(({ checkId }) => checkId)).size).toBe(2);
  expect(await claim("e")).toEqual([]);

  await store.releaseChecks(claimed);
  expect(await claim("e")).toHaveLength(2);
});

test("a worker that lost its check saves nothing", async () => {
  const sheet = await makeSheet();
  const scope = await sheet.publish();
  const store = triggerStore(database());
  const request = { workerId: "slow", atMost: 5, atMostPerConnection: 2 };
  const [old] = await store.claimChecks({ ...request, claimForMs: 1 });
  await new Promise((resolve) => setTimeout(resolve, 20));
  // The same worker may take it again while its older look still goes on.
  const [now] = await store.claimChecks({ ...request, claimForMs: 60_000 });
  if (!old?.watchers[0] || !now) throw new Error("Not claimed");

  const result = {
    snapshot: { seen: true },
    problem: null,
    calls: 1,
    nextCheckInMs: 60_000,
    stoppedLoops: [],
    runs: [
      {
        triggerId: old.watchers[0].id,
        items: [{}],
        duplicateKey: "x",
        depth: 0,
      },
    ],
  };
  await store.failCheck(old, {
    error: { kind: "temporary", message: "late" },
    nextCheckInMs: 1,
  });
  expect(await store.saveCheck(old, result)).toBe(false);
  expect(await started(scope)).toEqual([]);
  expect(await sheet.row()).toMatchObject({ snapshot: null, failures: 0 });

  expect(await store.saveCheck(now, result)).toBe(true);
  expect(await started(scope)).toHaveLength(1);
});

test("a look that fails is saved, waits longer, and loses no change", async () => {
  const sheet = await makeSheet({ plan: "ai-own-key" });
  const scope = await sheet.publish();
  startLoop(database(), nodes);
  await sheet.look();

  look.mockImplementation(() => {
    throw new TemporaryError("Google is not well");
  });
  sheet.write({ B2: "new" });
  await sheet.look();
  await sheet.look();
  const failed = await sheet.row();
  expect(failed).toMatchObject({
    failures: 2,
    error: { kind: "temporary", message: "Google is not well" },
  });
  const wait = failed.nextCheckAt.getTime() - Date.now();
  expect(wait).toBeGreaterThan(90_000);
  expect(wait).toBeLessThan(121_000);

  look.mockImplementation(() => structuredClone(sheets));
  await sheet.look();
  expect(await sheet.row()).toMatchObject({ failures: 0, error: null });
  expect(await started(scope)).toHaveLength(1);
});

test("a look that was too much for the app is tried again when there is room", async () => {
  const sheet = await makeSheet();
  await sheet.publish();
  look.mockImplementation(() => {
    throw new BusyError("Slow down", 20_000);
  });
  startLoop(database(), nodes);
  const wait = async () => {
    await sheet.look();
    const { nextCheckAt } = await sheet.row();
    return Math.round((nextCheckAt.getTime() - Date.now()) / 5_000) * 5;
  };
  expect(await wait()).toBe(20);
  expect(await wait(), "and later when it was too much again").toBe(600);
});

test("an expired sign-in is renewed once, and the look goes on", async () => {
  const sheet = await makeSheet();
  await sheet.publish();
  const seen: unknown[] = [];
  const picky = testNodes(
    sheetNode(({ connection }) => {
      const token = connection?.secrets.token;
      seen.push(token);
      if (token === "old") throw new SignInExpiredError("401");
      return sheets;
    }),
  );
  const saved = (token: string) =>
    ({ id: sheet.connectionId, app: "google", sealed: { token } }) as unknown;
  startLoop(database(), picky, {
    connections: {
      read: async () =>
        new Map([[sheet.connectionId, saved("old") as SealedConnection]]),
      refresh: async () => saved("new") as SealedConnection,
    },
    keys: {
      open: async (_workspaceId: string, sealed: unknown) =>
        JSON.stringify(sealed),
      seal: notUsed,
      newSeal: notUsed,
    },
  });
  await sheet.look();
  expect(seen).toEqual(["old", "new"]);
  expect(await sheet.row()).toMatchObject({ failures: 0 });
});

test("a damaged login never ends up in the saved error", async () => {
  const sheet = await makeSheet();
  await sheet.publish();
  startLoop(database(), nodes, {
    keys: {
      open: async () => "s3cret-token",
      seal: notUsed,
      newSeal: notUsed,
    },
  });
  await sheet.look();
  expect(await sheet.row()).toMatchObject({
    failures: 1,
    error: {
      kind: "permanent",
      message: "This connection is damaged. Connect it again.",
    },
  });
});

test("a stopping worker hands its check back at once", async () => {
  const sheet = await makeSheet();
  await sheet.publish();
  look.mockImplementation(() => new Promise<Sheets>(() => {}) as never);
  const loop = startLoop(database(), nodes);
  await eventually(async () =>
    expect((await sheet.row()).claimedBy).toBe(loop.workerId),
  );
  loop.stop();
  await loop.finished;
  expect(await sheet.row()).toMatchObject({
    claimedBy: null,
    claimExpiresAt: null,
  });
});

test("a check that nothing watches any more is removed", async () => {
  const sheet = await makeSheet();
  const { workflowId } = await sheet.publish();
  await sheet.publish({ form: { type: "google-form" } }, workflowId);
  const watched = await makeSheet();
  await watched.publish();
  await triggerStore(database()).removeOld();
  expect(await database().check.findMany()).toMatchObject([
    { resource: watched.resource },
  ]);
});
