import {
  deleteWorkflow,
  startTestRun,
  triggerStore,
} from "@z8x/adapters/postgres";
import { nodes } from "@z8x/nodes";
import pg from "pg";
import { beforeAll, expect, onTestFinished, test, vi } from "vitest";
import { engineTest, sentNumber, until } from "./engine/setup";
import {
  eventually,
  publish,
  runsOf,
  startLoop,
  testNodes,
} from "./trigger-setup";

const t = engineTest();
beforeAll(t.findUrl);

const n = (step: string) => ({ n: `@<${step}.n>@` });

test("deleting a workflow while it runs stops the run, and the worker goes on", async () => {
  const workspaceId = await t.workspace();
  const steps: Parameters<typeof t.workflow>[1] = [
    ["first", "ask", n("begin")],
    ["second", "ask", n("first")],
  ];
  const lines = ["begin > first", "first > second"];
  const deleted = await t.workflow(workspaceId, steps, lines);
  const other = await t.workflow(workspaceId, steps, lines);

  const sent: number[] = [];
  const answers = Promise.withResolvers<void>();
  const worker = t.worker({
    answer: async (request) => {
      sent.push(sentNumber(request));
      if (sentNumber(request) === 1) await answers.promise;
      return undefined;
    },
    settings: { saveEveryMs: 50 },
  });
  let hasEnded = false;
  worker.finished.finally(() => {
    hasEnded = true;
  });
  onTestFinished(async () => {
    worker.stop();
    await worker.finished;
  });

  await t.start(deleted, [{ n: 1 }]);
  await until(() => sent.includes(1));
  expect(await deleteWorkflow(t.database(), deleted)).toBe(true);
  answers.resolve();

  // The same worker still runs others.
  const ids = await t.start(other, [{ n: 2 }]);
  await t.settled(ids);
  expect((await t.run(ids[0] ?? "")).status).toBe("succeeded");
  expect(hasEnded).toBe(false);
  // The second step of the deleted one was never sent.
  expect(sent).toEqual([1, 2, 2]);
  const { workflowId } = deleted;
  expect(await t.database().run.count({ where: { workflowId } })).toBe(0);
});

test("deleting many workflows while they run and save never fails", async () => {
  const workspaceId = await t.workspace();
  const errors = vi.spyOn(console, "error");
  onTestFinished(() => errors.mockRestore());
  const worker = t.worker({ settings: { saveEveryMs: 5 } });
  onTestFinished(async () => {
    worker.stop();
    await worker.finished;
  });
  await Promise.all(
    Array.from({ length: 20 }, async (_, at) => {
      const workflow = await t.workflow(
        workspaceId,
        [
          ["first", "ask", n("begin")],
          ["second", "ask", n("first")],
        ],
        ["begin > first", "first > second"],
        { runsAtOnce: 5 },
      );
      await t.start(workflow, [{ n: at }], 5);
      await new Promise((resolve) => setTimeout(resolve, at * 5));
      expect(await deleteWorkflow(t.database(), workflow)).toBe(true);
    }),
  );
  expect(errors).not.toHaveBeenCalled();
});

test("deleting a workflow that a schedule starts leaves the trigger loop going", async () => {
  const database = t.database();
  const workspaceId = await t.workspace();
  const errors = vi.spyOn(console, "error");
  onTestFinished(() => errors.mockRestore());
  startLoop(database, testNodes());

  const everyMinute = {
    every: { type: "test-schedule", settings: { cron: "* * * * *" } },
  };
  const makeDue = async () => {
    const scope = await publish(database, { workspaceId }, everyMinute);
    await database.trigger.updateMany({
      where: { workflowId: scope.workflowId },
      data: { nextRunAt: new Date(Date.now() - 1_000) },
    });
    return scope;
  };
  const deleted = await makeDue();
  await eventually(async () =>
    expect(await runsOf(database, deleted)).toHaveLength(1),
  );
  // Read just before the workflow was deleted, and started just after.
  const triggers = triggerStore(database);
  const [trigger] = await database.trigger.findMany({
    where: { workflowId: deleted.workflowId },
  });
  expect(await deleteWorkflow(database, deleted)).toBe(true);
  await triggers.startSchedules([
    {
      triggerId: trigger?.id ?? "",
      dueAt: trigger?.nextRunAt ?? new Date(),
      timeZone: "Asia/Kolkata",
      nextRunAt: new Date(),
      run: null,
    },
  ]);

  const other = await makeDue();
  await eventually(async () =>
    expect(await runsOf(database, other)).toHaveLength(1),
  );
  expect(errors).not.toHaveBeenCalled();
});

test("deleting a workflow while it is being published tries again", async () => {
  const database = t.database();
  const workspaceId = await t.workspace();
  const { workflowId } = await publish(
    database,
    { workspaceId },
    { every: { type: "test-schedule", settings: { cron: "0 9 * * *" } } },
  );
  // Publishing locks the workflow first and then its triggers.
  const publisher = new pg.Client({ connectionString: t.databaseUrl() });
  await publisher.connect();
  onTestFinished(() => publisher.end());
  // Whoever has waited this long looks for a deadlock, and is the one that Postgres
  // stops. The deletion waits for one second, so it always looks first.
  await publisher.query("SET deadlock_timeout = '30s'");
  await publisher.query("BEGIN");
  await publisher.query("SELECT 1 FROM workflows WHERE id = $1 FOR UPDATE", [
    workflowId,
  ]);
  const deleting = deleteWorkflow(database, { workspaceId, workflowId });
  const failure = deleting.then(
    () => null,
    (error) => error,
  );
  await until(async () => {
    const [row] = await database.$queryRaw<{ waiting: number }[]>`
      SELECT count(*)::int AS waiting FROM pg_stat_activity
      WHERE datname = current_database() AND wait_event_type = 'Lock'`;
    return row?.waiting === 1;
  });
  // Now each waits for the other, and Postgres stops the deletion.
  await publisher.query("UPDATE triggers SET updated_at = now()");
  await publisher.query("COMMIT");

  expect(await failure).toBeNull();
  expect(await deleting).toBe(true);
  expect(await database.workflow.count({ where: { id: workflowId } })).toBe(0);
});

test("starting a run of a workflow that is being deleted does not find it", async () => {
  const database = t.database();
  const workspaceId = await t.workspace();
  const { id: workflowId } = await database.workflow.create({
    data: {
      workspaceId,
      name: "Deleted",
      draft: {
        inputs: [],
        steps: [
          {
            id: "begin",
            name: "MANUAL_TRIGGER_1",
            type: "manual-trigger",
            version: 1,
            settings: {},
          },
        ],
        lines: [],
      },
    },
  });
  const testRun = () =>
    startTestRun(database, { workspaceId, workflowId }, { revision: 0, nodes });
  // The next one uses the same version, so only adding the run is left to do.
  expect(await testRun()).toMatchObject({ result: "started" });

  const deleter = new pg.Client({ connectionString: t.databaseUrl() });
  await deleter.connect();
  onTestFinished(() => deleter.end());
  await deleter.query("BEGIN");
  await deleter.query("DELETE FROM workflows WHERE id = $1", [workflowId]);
  const answer = testRun().catch((error) => error);
  await until(async () => {
    const [row] = await database.$queryRaw<{ waiting: number }[]>`
      SELECT count(*)::int AS waiting FROM pg_stat_activity
      WHERE datname = current_database() AND wait_event_type = 'Lock'`;
    return row?.waiting === 1;
  });
  await deleter.query("COMMIT");
  expect(await answer).toBeNull();
});
