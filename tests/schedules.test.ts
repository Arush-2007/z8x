import { connectDatabase, triggerStore } from "@z8x/adapters/postgres";
import { limits } from "@z8x/core/limits";
import { expect, onTestFinished, test, vi } from "vitest";
import { testDatabase } from "./database";
import { testServer } from "./server";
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
      Array.from({ length: 250 }, (_, n) => [`daily_${n}`, daily]),
    ),
  );
  await makeDue(scope, 1000);
  startLoop(database(), testNodes());
  await eventually(async () =>
    expect(await runsOf(database(), scope)).toHaveLength(250),
  );
});

test("a schedule that is stopped for any reason moves on without a run", async () => {
  const paused = await makeSchedule();
  await database().workflow.update({
    where: { id: paused.workflowId },
    data: { pausedAt: new Date() },
  });
  const failed = await makeSchedule();
  await database().workflow.update({
    where: { id: failed.workflowId },
    data: { pausedAt: new Date(), pauseReason: "failures" },
  });
  const expired = await makeSchedule({ paidUntil: new Date(Date.now() - 1) });
  const usedUp = await makeSchedule();
  await database().$executeRaw`
    INSERT INTO usage (workspace_id, month, runs) VALUES (
      ${usedUp.workspaceId}::uuid,
      date_trunc('month', now() AT TIME ZONE 'UTC')::date,
      ${limits.runsPerMonth.basic})`;
  const all = [paused, failed, expired, usedUp];
  for (const schedule of all) await makeDue(schedule, 1000);
  startLoop(database(), testNodes());

  for (const schedule of all) {
    await movedOn(schedule);
    // A missed time is no event, so it is not kept either.
    expect(await runsOf(database(), schedule)).toEqual([]);
  }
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

test("times stay right when the database is not set to UTC", async () => {
  const [row] = await database().$queryRaw<{ name: string }[]>`
    SELECT current_database() AS name`;
  await database().$executeRawUnsafe(
    `ALTER DATABASE ${row?.name} SET timezone = 'Asia/Kolkata'`,
  );
  const url = new URL(testServer());
  url.pathname = row?.name ?? "";
  // The setting counts only for new connections.
  const indian = connectDatabase(url.href);
  onTestFinished(() => indian.$disconnect());

  const scope = await makeSchedule();
  await makeDue(scope, 1000);
  const { nextRunAt } = await trigger(scope);
  const due = await triggerStore(indian).dueSchedules(100);
  expect(due.find(({ workflowId }) => workflowId === scope.workflowId)).toEqual(
    expect.objectContaining({ dueAt: nextRunAt }),
  );
  startLoop(indian, testNodes());
  await movedOn(scope);
  expect(await runsOf(database(), scope)).toHaveLength(1);
});
