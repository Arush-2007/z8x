import {
  readFailureEmails,
  readWorkspaceSettings,
  saveFailureEmails,
  saveWorkspaceSettings,
  triggerStore,
} from "@z8x/adapters/postgres";
import { expect, test } from "vitest";
import { testDatabase } from "./database";
import { makeWorkspace, publish, runsOf, testNodes } from "./trigger-setup";

const database = testDatabase();
const nodes = testNodes();
const nine = { type: "test-schedule", settings: { cron: "0 9 * * *" } };

const save = (workspaceId: string, timeZone: string, name = "Bakery") =>
  saveWorkspaceSettings(database(), { workspaceId, name, timeZone, nodes });

/** The next time of each schedule, as `HH:MM` in UTC. */
async function nextTimes(workspaceId: string) {
  const triggers = await database().trigger.findMany({
    where: { workspaceId },
    orderBy: { startNode: "asc" },
  });
  return triggers.map(({ nextRunAt }) =>
    nextRunAt?.toISOString().slice(11, 16),
  );
}

test("a new time zone moves the schedules that have none of their own", async () => {
  const workspaceId = await makeWorkspace(database());
  const other = await makeWorkspace(database());
  const own = { cron: "0 9 * * *", timeZone: "America/New_York" };
  const steps = {
    a: nine,
    b: { type: "test-schedule", settings: own },
    c: { type: "test-schedule", settings: { cron: "30 18 * * 1" } },
  };
  await publish(database(), { workspaceId }, steps);
  await publish(database(), { workspaceId: other }, { a: nine });
  const [, newYork] = await nextTimes(workspaceId);
  expect(await nextTimes(workspaceId)).toEqual(["03:30", newYork, "13:00"]);

  await save(workspaceId, "Asia/Tokyo");
  expect(await readWorkspaceSettings(database(), workspaceId)).toEqual({
    name: "Bakery",
    timeZone: "Asia/Tokyo",
  });
  expect(await nextTimes(workspaceId)).toEqual(["00:00", newYork, "09:30"]);
  expect(await nextTimes(other)).toEqual(["03:30"]);
  const next = await database().trigger.findMany({ where: { workspaceId } });
  for (const { nextRunAt } of next) {
    expect(nextRunAt?.getTime()).toBeGreaterThan(Date.now());
  }
});

test("a schedule that is due still starts, and then follows the new time zone", async () => {
  const workspaceId = await makeWorkspace(database());
  const scope = await publish(database(), { workspaceId }, { a: nine });
  const dueAt = new Date(Date.now() - 5_000);
  await database().trigger.updateMany({
    where: { workspaceId },
    data: { nextRunAt: dueAt },
  });
  const triggers = triggerStore(database());
  const mine = async () =>
    (await triggers.dueSchedules(100)).find(
      (schedule) => schedule.workspaceId === workspaceId,
    );
  // A worker has read it, and saves its start only after the change.
  const before = await mine();
  await save(workspaceId, "Asia/Tokyo");
  const start = (timeZone: string, nextRunAt: Date) =>
    triggers.startSchedules([
      {
        triggerId: before?.id ?? "",
        dueAt,
        timeZone,
        nextRunAt,
        run: {
          triggerId: before?.id ?? "",
          items: [{ time: dueAt.toISOString() }],
          duplicateKey: "once",
          depth: 0,
        },
      },
    ]);
  await start("Asia/Kolkata", new Date("2030-01-01T03:30:00Z"));
  expect(await runsOf(database(), scope)).toEqual([]);

  expect(await mine()).toMatchObject({ dueAt, timeZone: "Asia/Tokyo" });
  await start("Asia/Tokyo", new Date("2030-01-01T00:00:00Z"));
  expect(await runsOf(database(), scope)).toHaveLength(1);
  expect(await nextTimes(workspaceId)).toEqual(["00:00"]);
});

test("publishing while the time zone changes never keeps the old one", async () => {
  const workspaceId = await makeWorkspace(database());
  const scope = await publish(database(), { workspaceId }, { a: nine });
  for (const [zone, time] of [
    ["Asia/Tokyo", "00:00"],
    ["Asia/Kolkata", "03:30"],
    ["Asia/Dubai", "05:00"],
  ] as const) {
    await Promise.all([
      publish(database(), scope, { a: nine }),
      save(workspaceId, zone),
      publish(database(), scope, { a: nine }),
    ]);
    expect(await nextTimes(workspaceId)).toEqual([time]);
  }
});

test("the name alone moves no schedule", async () => {
  const workspaceId = await makeWorkspace(database());
  await publish(database(), { workspaceId }, { a: nine });
  const later = new Date("2030-01-01T00:00:00Z");
  await database().trigger.updateMany({
    where: { workspaceId },
    data: { nextRunAt: later },
  });
  await save(workspaceId, "Asia/Kolkata", "Another name");
  const [trigger] = await database().trigger.findMany({
    where: { workspaceId },
  });
  expect(trigger?.nextRunAt).toEqual(later);
});

test("each person of a workspace has their own switch", async () => {
  const workspaceId = await makeWorkspace(database());
  const members = ["asha", "ravi"].map((userId) => ({ workspaceId, userId }));
  for (const { userId } of members) {
    await database().user.create({
      data: {
        id: userId,
        name: userId,
        email: `${userId}@example.com`,
        members: { create: { workspaceId } },
      },
    });
  }
  const [asha, ravi] = members;
  if (!asha || !ravi) throw new Error("There are two");
  expect(await readFailureEmails(database(), asha)).toBe(true);
  await saveFailureEmails(database(), asha, false);
  expect(await readFailureEmails(database(), asha)).toBe(false);
  expect(await readFailureEmails(database(), ravi)).toBe(true);
  // Somebody else's workspace has no switch for this person.
  const other = {
    userId: "asha",
    workspaceId: await makeWorkspace(database()),
  };
  await expect(saveFailureEmails(database(), other, false)).rejects.toThrow();
});
