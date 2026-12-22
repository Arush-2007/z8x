import { PublishError } from "@z8x/core/references";
import { expect, test } from "vitest";
import { testDatabase } from "./database";
import {
  makeConnection,
  makeWorkspace,
  publish,
  type Step,
} from "./trigger-setup";

const database = testDatabase();

const daily: Step = {
  type: "test-schedule",
  settings: { cron: "0 9 * * *" },
};
const form: Step = { type: "google-form" };

const triggersOf = (workflowId: string) =>
  database().trigger.findMany({
    where: { workflowId },
    orderBy: { startNode: "asc" },
  });

test("publishing twice keeps one row per trigger, with the same address", async () => {
  const scope = await publish(
    database(),
    { workspaceId: await makeWorkspace(database()) },
    { daily, form },
  );
  const first = await triggersOf(scope.workflowId);
  expect(first.map(({ startNode }) => startNode)).toEqual(["daily", "form"]);

  await publish(database(), scope, { daily, form });
  const second = await triggersOf(scope.workflowId);
  const kept = ({ id, webhookToken }: (typeof first)[number]) => [
    id,
    webhookToken,
  ];
  expect(second.map(kept)).toEqual(first.map(kept));

  await publish(database(), scope, { form });
  expect((await triggersOf(scope.workflowId)).map(kept)).toEqual(
    first.slice(1).map(kept),
  );
});

test("a private version changes no triggers", async () => {
  const scope = await publish(
    database(),
    { workspaceId: await makeWorkspace(database()) },
    { form },
  );
  await publish(database(), scope, { daily }, { isPrivate: true });
  expect(await triggersOf(scope.workflowId)).toMatchObject([
    { startNode: "form" },
  ]);
});

test("the workflow's own inputs are filled in", async () => {
  const { workflowId } = await publish(
    database(),
    { workspaceId: await makeWorkspace(database()) },
    { daily: { ...daily, settings: { cron: "0 @<inputs.hour>@ * * *" } } },
    { inputs: [{ name: "hour", label: "Hour", kind: "number", value: 7 }] },
  );
  const [trigger] = await triggersOf(workflowId);
  expect(trigger?.settings).toEqual({ cron: "0 7 * * *" });
  // 7:00 in India.
  expect(trigger?.nextRunAt?.toISOString()).toMatch(/T01:30:00.000Z$/);
});

test("a schedule that cannot be read is refused, and nothing is published", async () => {
  const workspaceId = await makeWorkspace(database());
  const scope = await publish(database(), { workspaceId }, { form });
  const wrong = { ...daily, settings: { cron: "0 99 * * *" } };
  await expect(publish(database(), scope, { wrong })).rejects.toThrow(
    "“wrong” cannot start",
  );
  await expect(
    publish(database(), scope, { wrong: { ...daily, settings: {} } }),
  ).rejects.toThrow("“wrong” has a wrong setting “cron”");

  expect(
    await database().workflowVersion.count({
      where: { workflowId: scope.workflowId },
    }),
  ).toBe(1);
});

test("a schedule that is due keeps its time when published again", async () => {
  const scope = await publish(
    database(),
    { workspaceId: await makeWorkspace(database()) },
    { daily },
  );
  const due = new Date(Date.now() - 1000);
  await database().trigger.updateMany({
    where: { workflowId: scope.workflowId },
    data: { nextRunAt: due },
  });
  await publish(database(), scope, { daily });
  expect((await triggersOf(scope.workflowId))[0]?.nextRunAt).toEqual(due);

  const later = { ...daily, settings: { cron: "0 10 * * *" } };
  await publish(database(), scope, { daily: later });
  const [trigger] = await triggersOf(scope.workflowId);
  expect(trigger?.nextRunAt?.getTime()).toBeGreaterThan(Date.now());
});

test("a trigger cannot use a connection of another workspace or app", async () => {
  const ours = await makeWorkspace(database());
  const theirs = await makeWorkspace(database());
  const sheet = (connectionId?: string): Record<string, Step> => ({
    sheet: {
      type: "test-sheet",
      settings: { sheet: "publishing", tab: "A" },
      connectionId,
    },
  });
  for (const connectionId of [
    await makeConnection(database(), theirs),
    await makeConnection(database(), ours, "telegram"),
    "not-an-id",
    undefined,
  ]) {
    await expect(
      publish(database(), { workspaceId: ours }, sheet(connectionId)),
    ).rejects.toThrow(PublishError);
  }
  expect(await database().check.count()).toBe(0);
});

test("webhooks that arrive while a workflow is published do not block it", async () => {
  const { triggerStore } = await import("@z8x/adapters/postgres");
  const store = triggerStore(database());
  const scope = await publish(
    database(),
    { workspaceId: await makeWorkspace(database()) },
    { form },
  );
  const [trigger] = await triggersOf(scope.workflowId);
  if (!trigger) throw new Error("No trigger");

  const work: Promise<unknown>[] = [];
  for (let n = 0; n < 20; n++) {
    work.push(publish(database(), scope, { form }));
    work.push(
      store.startFromWebhook(trigger, {
        triggerId: trigger.id,
        items: [],
        duplicateKey: `${trigger.id}:${n}`,
        depth: 0,
      }),
    );
  }
  await Promise.all(work);
  expect(
    await database().run.count({ where: { workflowId: scope.workflowId } }),
  ).toBe(20);
});
