import { connectDatabase, triggerStore } from "@z8x/adapters/postgres";
import { limits } from "@z8x/core/limits";
import { problemsNow } from "@z8x/core/triggers";
import { beforeEach, expect, onTestFinished, test, vi } from "vitest";
import { testDatabase } from "./database";
import {
  eventually,
  makeWorkspace,
  publish,
  startLoop,
  testNodes,
} from "./trigger-setup";

const database = testDatabase();
const problems = () => problemsNow(triggerStore(database()));

beforeEach(async () => {
  await database().workspace.deleteMany();
  await database().worker.deleteMany();
});

const secondsAgo = (seconds: number) => new Date(Date.now() - seconds * 1000);
const alive = (seconds = 0) =>
  database().worker.create({
    data: { id: `${Math.random()}`, lastAliveAt: secondsAgo(seconds) },
  });

async function makeWorkflow(workspaceId?: string) {
  const scope = await publish(
    database(),
    { workspaceId: workspaceId ?? (await makeWorkspace(database())) },
    { form: { type: "google-form" } },
  );
  const addRun = (data = {}) =>
    database().run.create({
      data: {
        workspaceId: scope.workspaceId,
        workflowId: scope.workflowId,
        workflowVersionId: scope.versionId,
        startNode: "form",
        triggerData: [],
        ...data,
      },
    });
  return { ...scope, addRun };
}

const waiting = { status: "queued", wakeAt: secondsAgo(40) } as const;
const running = {
  status: "running",
  claimExpiresAt: new Date(Date.now() + 600_000),
} as const;
const stuck = ["A run that is free to start has waited over 30 seconds"];

test("the trigger loop says that it is alive, and removes old workers", async () => {
  expect(await problems()).toEqual(["No worker has been alive for 2 minutes"]);
  await alive(2 * 24 * 60 * 60);
  const { workerId } = startLoop(database(), testNodes());
  await eventually(async () => expect(await problems()).toEqual([]));
  await eventually(async () =>
    expect(await database().worker.findMany()).toMatchObject([
      { id: workerId },
    ]),
  );
});

test("a worker that has been quiet for 2 minutes is a problem", async () => {
  await alive(110);
  expect(await problems()).toEqual([]);
  await database().worker.updateMany({
    data: { lastAliveAt: secondsAgo(130) },
  });
  expect(await problems()).toEqual(["No worker has been alive for 2 minutes"]);
});

test("a run that is free to start and waits over 30 seconds is a problem", async () => {
  await alive();
  const { addRun } = await makeWorkflow();
  await addRun({ status: "queued", wakeAt: secondsAgo(10) });
  await addRun({ status: "queued", wakeAt: secondsAgo(-600) });
  await addRun({ status: "paused", wakeAt: secondsAgo(600) });
  await addRun({
    status: "succeeded",
    wakeAt: secondsAgo(600),
    finishedAt: secondsAgo(300),
  });
  expect(await problems()).toEqual([]);
  await addRun(waiting);
  expect(await problems()).toEqual(stuck);
});

test("a held run is not a problem, but a test run that waits is", async () => {
  await alive();
  const { addRun, workflowId, workspaceId } = await makeWorkflow();
  await database().workflow.update({
    where: { id: workflowId },
    data: { pausedAt: new Date(), pauseReason: "person" },
  });
  await addRun(waiting);
  await addRun({ ...waiting, startedAt: secondsAgo(600) });
  await addRun({ status: "running", claimExpiresAt: secondsAgo(40) });
  await addRun({ ...waiting, status: "kept" });
  expect(await problems()).toEqual([]);

  const { versionId } = await publish(
    database(),
    { workspaceId, workflowId },
    { form: { type: "google-form" } },
    { isPrivate: true },
  );
  await addRun({ ...waiting, workflowVersionId: versionId });
  expect(await problems()).toEqual(stuck);
});

test("a run whose worker died is free to start", async () => {
  await alive();
  const { addRun } = await makeWorkflow();
  await addRun({ status: "running", claimExpiresAt: secondsAgo(40) });
  expect(await problems()).toEqual(stuck);
});

test("a run held back by its workflow's limit is not a problem", async () => {
  await alive();
  const { addRun, workflowId } = await makeWorkflow();
  await addRun(waiting);
  await addRun(running);
  expect(await problems()).toEqual([]);

  // A workflow may allow more than one.
  await database().workflow.update({
    where: { id: workflowId },
    data: { runsAtOnce: 2 },
  });
  expect(await problems()).toEqual(stuck);
});

test("a run that was held back until a moment ago is not a problem yet", async () => {
  await alive();
  const { addRun } = await makeWorkflow();
  await addRun(waiting);
  await addRun({ status: "succeeded", finishedAt: secondsAgo(5) });
  expect(await problems()).toEqual([]);
});

test("a run held back by its workspace's or the worker's limit is not a problem", async () => {
  await alive();
  const held = await makeWorkflow();
  await held.addRun(waiting);
  for (let n = 0; n < limits.runsAtOncePerWorkspace; n++) {
    await (await makeWorkflow(held.workspaceId)).addRun(running);
  }
  expect(await problems()).toEqual([]);

  const free = await makeWorkflow();
  await free.addRun(waiting);
  expect(await problems()).toEqual(stuck);
  const left = limits.runsAtOncePerWorker - limits.runsAtOncePerWorkspace;
  for (let n = 0; n < left; n++) {
    await (await makeWorkflow()).addRun(running);
  }
  expect(await problems()).toEqual([]);
});

test("a database that cannot be reached is a problem", async () => {
  const errors = vi.spyOn(console, "error").mockImplementation(() => {});
  const gone = connectDatabase("postgresql://nobody@127.0.0.1:1/none");
  onTestFinished(async () => {
    errors.mockRestore();
    await gone.$disconnect();
  });
  expect(await problemsNow(triggerStore(gone))).toEqual([
    "The database cannot be reached",
  ]);
});
