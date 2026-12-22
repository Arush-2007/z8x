import { triggerStore } from "@z8x/adapters/postgres";
import { expect, onTestFinished, test, vi } from "vitest";
import { testDatabase } from "./database";
import {
  eventually,
  makeWorkspace,
  publish,
  runsOf,
  type Scope,
  startLoop,
  testNodes,
} from "./trigger-setup";

const database = testDatabase();

async function makeSchedule(data = {}) {
  const workspaceId = await makeWorkspace(database(), data);
  return publish(
    database(),
    { workspaceId },
    { daily: { type: "test-schedule", settings: { cron: "0 9 * * *" } } },
  );
}

const makeDue = ({ workflowId }: Scope, ago: number) =>
  database().trigger.updateMany({
    where: { workflowId },
    data: { nextRunAt: new Date(Date.now() - ago) },
  });

const trigger = ({ workflowId }: Scope) =>
  database().trigger.findFirstOrThrow({ where: { workflowId } });

const movedOn = (scope: Scope) =>
  eventually(async () => {
    const { nextRunAt } = await trigger(scope);
    expect(nextRunAt?.getTime()).toBeGreaterThan(Date.now());
  });

const day = 24 * 60 * 60 * 1000;

test("a schedule missed for five days runs once, also with two workers", async () => {
  const scope = await makeSchedule();
  await makeDue(scope, 5 * day);
  const { id, nextRunAt } = await trigger(scope);
  startLoop(database(), testNodes());
  startLoop(database(), testNodes());

  await movedOn(scope);
  // Long enough for both workers to look again.
  await new Promise((resolve) => setTimeout(resolve, 1500));
  const time = nextRunAt?.toISOString();
  expect(await runsOf(database(), scope)).toMatchObject([
    {
      startNode: "daily",
      triggerData: [{ time }],
      duplicateKey: `${id}:${time}`,
      depth: 0,
    },
  ]);
});

test("many schedules that are due together all start", async () => {
  const workspaceId = await makeWorkspace(database());
  const daily = { type: "test-schedule", settings: { cron: "0 9 * * *" } };
  const scope = await publish(
    database(),
    { workspaceId },
    Object.fromEntries(
      Array.from({ length: 250 }, (_, n) => [`daily-${n}`, daily]),
    ),
  );
  await makeDue(scope, 1000);
  startLoop(database(), testNodes());
  await eventually(async () =>
    expect(await runsOf(database(), scope)).toHaveLength(250),
  );
});

test("a paused or expired schedule moves on without a run", async () => {
  const paused = await makeSchedule();
  await database().workflow.update({
    where: { id: paused.workflowId },
    data: { pausedAt: new Date() },
  });
  const expired = await makeSchedule({ paidUntil: new Date(Date.now() - 1) });
  await makeDue(paused, 1000);
  await makeDue(expired, 1000);
  startLoop(database(), testNodes());

  await movedOn(paused);
  await movedOn(expired);
  expect(await runsOf(database(), paused)).toEqual([]);
  expect(await runsOf(database(), expired)).toEqual([]);
});

test("a schedule that breaks does not stop the others", async () => {
  const errors = vi.spyOn(console, "error").mockImplementation(() => {});
  onTestFinished(() => errors.mockRestore());
  const broken = await makeSchedule();
  await database().trigger.updateMany({
    where: { workflowId: broken.workflowId },
    data: { settings: { cron: "nonsense" } },
  });
  const good = await makeSchedule();
  await makeDue(broken, 2000);
  await makeDue(good, 1000);
  startLoop(database(), testNodes());

  await movedOn(good);
  await movedOn(broken);
  expect(await runsOf(database(), good)).toHaveLength(1);
  expect(await runsOf(database(), broken)).toEqual([]);
});

test("the loop goes on after the database could not be reached", async () => {
  const errors = vi.spyOn(console, "error").mockImplementation(() => {});
  const logs = vi.spyOn(console, "log").mockImplementation(() => {});
  onTestFinished(() => {
    errors.mockRestore();
    logs.mockRestore();
  });
  const scope = await makeSchedule();
  await makeDue(scope, 1000);
  const store = triggerStore(database());
  let failures = 0;
  startLoop(database(), testNodes(), {
    triggers: {
      ...store,
      dueSchedules: async (atMost) => {
        if (failures++ < 2) throw new Error("connection refused");
        return store.dueSchedules(atMost);
      },
    },
  });
  await movedOn(scope);
  expect(errors).toHaveBeenCalledTimes(1);
  expect(await runsOf(database(), scope)).toHaveLength(1);
});
