import {
  discardKeptEvents,
  listKeptEvents,
  listNotices,
  pauseWorkflow,
  planResume,
  readRunProgress,
  readSamples,
  resumeWorkflow,
  runAgain,
  startKeptEvents,
  triggerStore,
} from "@z8x/adapters/postgres";
import { limits } from "@z8x/core/limits";
import { nodes } from "@z8x/nodes";
import { beforeEach, expect, test } from "vitest";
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

const db = testDatabase();
beforeEach(async () => {
  await db().run.deleteMany();
});

const FORM = { form: { type: "google-form" } };
const daysAgo = (days: number) => new Date(Date.now() - days * 86_400_000);

type Form = Scope & { versionId: string };

/** A workflow with a form, stopped for a reason. */
async function makeForm(
  reason: "failures" | "person" | "unpaid" | "limit" | null = "failures",
  workspace?: string,
): Promise<Form> {
  const workspaceId = workspace ?? (await makeWorkspace(db()));
  const form = await publish(db(), { workspaceId }, FORM);
  if (reason === "failures" || reason === "person") await stop(form, reason);
  if (reason === "unpaid") await setPaid(form, daysAgo(1));
  if (reason === "limit") await setUsed(form, limits.runsPerMonth.basic);
  return form;
}

const stop = ({ workflowId }: Scope, pauseReason: string) =>
  db().workflow.update({
    where: { id: workflowId },
    data: { pausedAt: new Date(), pauseReason },
  });
const setPaid = ({ workspaceId }: Scope, paidUntil: Date) =>
  db().workspace.update({ where: { id: workspaceId }, data: { paidUntil } });
const setUsed = ({ workspaceId }: Scope, runs: number) =>
  db().$executeRaw`
    INSERT INTO usage (workspace_id, month, runs) VALUES (
      ${workspaceId}::uuid, date_trunc('month', now() AT TIME ZONE 'UTC')::date,
      ${runs})
    ON CONFLICT (workspace_id, month) DO UPDATE SET runs = excluded.runs`;
const used = async ({ workspaceId }: Scope) =>
  (await db().usage.findFirst({ where: { workspaceId } }))?.runs ?? 0;

/** Sends an answer of the form, as the webhook intake does. */
async function send({ workspaceId, workflowId }: Scope, key: string) {
  const { id } = await db().trigger.findFirstOrThrow({ where: { workflowId } });
  return triggerStore(db()).startFromWebhook(
    { id, workspaceId },
    { triggerId: id, items: [{ key }], duplicateKey: key, depth: 0 },
  );
}

const resume = async (scope: Scope) => {
  const seen = (await planResume(db(), scope))?.seen ?? "";
  return resumeWorkflow(db(), scope, {
    seen,
    able: "continue",
    unable: "cancel",
    busy: "wait",
  });
};
const statuses = async (scope: Scope) =>
  (await runsOf(db(), scope)).map(({ status }) => status);

test.each(["failures", "unpaid", "limit"] as const)(
  "an event that arrives while the workflow is stopped by %s is kept, and not counted",
  async (reason) => {
    const form = await makeForm(reason);
    const before = await used(form);
    expect(await send(form, "a")).toBe("kept");
    expect(await send(form, "a")).toBe("duplicate");
    expect(await runsOf(db(), form)).toMatchObject([
      { status: "kept", keptBecause: reason, triggerData: [{ key: "a" }] },
    ]);
    expect(await used(form)).toBe(before);
    expect(
      await listKeptEvents(db(), { workspaceId: form.workspaceId }),
    ).toEqual([
      {
        workflowId: form.workflowId,
        workflowName: "Test",
        count: 1,
        lost: 0,
        isFull: false,
        // The month being used up does not stop the workflow itself.
        stopped: reason === "limit" ? null : reason,
        latestAt: expect.any(Date),
      },
    ]);
  },
);

test("an event that arrives while a person has paused the workflow is ignored", async () => {
  const form = await makeForm("person");
  await setPaid(form, daysAgo(1));
  await setUsed(form, limits.runsPerMonth.basic);
  expect(await send(form, "a")).toBe("ignored");
  expect(await runsOf(db(), form)).toEqual([]);
});

test("nothing kept starts by itself, and it then runs with the live version", async () => {
  const form = await makeForm();
  await send(form, "a");
  await send(form, "b");
  expect(await startKeptEvents(db(), form)).toEqual({ result: "stopped" });

  // The person mends the workflow and resumes it.
  const mended = await publish(db(), form, {
    ...FORM,
    daily: { type: "test-schedule", settings: { cron: "0 9 * * *" } },
  });
  // Kept events are no runs, so they are not among the held ones.
  expect(await planResume(db(), form)).toMatchObject({ held: 0 });
  await resume(form);
  expect(await statuses(form)).toEqual(["kept", "kept"]);

  const [first] = await runsOf(db(), form);
  expect(await startKeptEvents(db(), { ...form, runId: first?.id })).toEqual({
    result: "started",
    started: 1,
    left: 0,
    lost: 0,
  });
  expect(await runsOf(db(), form)).toMatchObject([
    {
      status: "queued",
      workflowVersionId: mended.versionId,
      keptBecause: "failures",
      triggerData: [{ key: "a" }],
    },
    { status: "kept" },
  ]);
  expect(await used(form)).toBe(1);
  expect(await startKeptEvents(db(), { ...form, runId: first?.id })).toEqual({
    result: "too-late",
  });
});

test("only as many start as the month has room for, the oldest first", async () => {
  const form = await makeForm("limit");
  for (const key of ["a", "b", "c", "d"]) await send(form, key);
  expect(await startKeptEvents(db(), form)).toEqual({
    result: "started",
    started: 0,
    left: 4,
    lost: 0,
  });
  await setUsed(form, limits.runsPerMonth.basic - 3);
  expect(await startKeptEvents(db(), form)).toMatchObject({
    started: 3,
    left: 1,
  });
  expect(await statuses(form)).toEqual(["queued", "queued", "queued", "kept"]);
  expect(await used(form)).toBe(limits.runsPerMonth.basic);
});

test("two workflows that start their events together never pass the month", async () => {
  const one = await makeForm();
  const two = await makeForm("failures", one.workspaceId);
  const most = limits.runsPerMonth.basic;
  for (const form of [one, two]) {
    await db().run.createMany({
      data: Array.from({ length: most - 300 }, () => ({
        workspaceId: form.workspaceId,
        workflowId: form.workflowId,
        workflowVersionId: form.versionId,
        startNode: "form",
        triggerData: [],
        status: "kept" as const,
        keptBecause: "failures",
      })),
    });
    await resume(form);
  }
  // Nothing ran in this month yet, so there is no row to count in.
  expect(await used(one)).toBe(0);
  const answers = await Promise.all(
    [one, two].map((form) => startKeptEvents(db(), form)),
  );
  const started = answers.map((a) => (a?.result === "started" ? a.started : 0));
  expect(started.toSorted()).toEqual([300, most - 300]);
  expect(await used(one)).toBe(most);
});

test("of people who press at once, each event is started or discarded once", async () => {
  const form = await makeForm();
  for (let n = 0; n < 10; n += 1) await send(form, `${n}`);
  await resume(form);
  const answers = await Promise.all([
    startKeptEvents(db(), form),
    discardKeptEvents(db(), form),
    startKeptEvents(db(), form),
    discardKeptEvents(db(), form),
  ]);
  const count = async (status: string) =>
    (await statuses(form)).filter((one) => one === status).length;
  expect((await count("queued")) + (await count("stopped"))).toBe(10);
  expect(await used(form)).toBe(await count("queued"));
  const discarded = answers.filter((answer) => typeof answer === "number");
  expect(discarded.reduce((all, n) => all + n, 0)).toBe(await count("stopped"));
});

test("an event whose step is gone can only be discarded", async () => {
  const form = await makeForm();
  await send(form, "a");
  await publish(db(), form, { other: { type: "google-form" } });
  await resume(form);
  const { workspaceId } = form;
  const [run] = await runsOf(db(), form);
  const runId = run?.id ?? "";
  expect(await listKeptEvents(db(), { workspaceId })).toMatchObject([
    { count: 1, lost: 1 },
  ]);
  expect(await readRunProgress(db(), { workspaceId, runId })).toMatchObject({
    status: "kept",
    isLost: true,
  });
  expect(await startKeptEvents(db(), form)).toEqual({
    result: "started",
    started: 0,
    left: 0,
    lost: 1,
  });
  expect(await discardKeptEvents(db(), form)).toBe(1);
  expect(await listKeptEvents(db(), { workspaceId })).toEqual([]);
  // It stays known, so the same event is not kept again.
  await stop(form, "failures");
  expect(await runsOf(db(), form)).toMatchObject([
    { status: "stopped", keptBecause: "failures", startedAt: null },
  ]);
});

test("at most so many events are kept, and the bell says so", async () => {
  const form = await makeForm();
  const { workspaceId, workflowId, versionId } = form;
  await db().run.createMany({
    data: Array.from({ length: limits.keptEventsPerWorkflow - 1 }, () => ({
      workspaceId,
      workflowId,
      workflowVersionId: versionId,
      startNode: "form",
      triggerData: [],
      status: "kept" as const,
      keptBecause: "failures",
    })),
  });
  const notice = async () =>
    (await listNotices(db(), { workspaceId })).find(
      ({ kind }) => kind === "events-kept",
    );
  expect(await notice()).toMatchObject({ isFull: false });
  expect(await send(form, "last")).toBe("kept");
  expect(await notice()).toMatchObject({
    count: limits.keptEventsPerWorkflow,
    isFull: true,
  });
  expect(await send(form, "too many")).toBe("full");
  // One that is there already needs no room, so nobody has to send it again.
  expect(await send(form, "last")).toBe("duplicate");
  // Another workflow has its own room.
  expect(await send(await makeForm("failures", workspaceId), "a")).toBe("kept");
});

test("events that were kept too long are deleted", async () => {
  const form = await makeForm();
  await send(form, "old");
  await send(form, "new");
  await db().run.updateMany({
    where: { duplicateKey: "old" },
    data: { wakeAt: daysAgo(limits.daysEventsAreKept + 1) },
  });
  startLoop(db(), testNodes());
  await eventually(async () =>
    expect(await runsOf(db(), form)).toMatchObject([{ duplicateKey: "new" }]),
  );
});

test("a kept event is not the latest run, a sample, or something to run again", async () => {
  const form = await makeForm();
  await send(form, "a");
  const { workspaceId, workflowId } = form;
  const [run] = await runsOf(db(), form);
  expect(await readRunProgress(db(), { workspaceId, workflowId })).toBeNull();
  expect((await readSamples(db(), form, ["form"]))?.size).toBe(0);
  expect(
    await runAgain(db(), { workspaceId, runId: run?.id ?? "", nodes }),
  ).toEqual({
    result: "kept",
  });
  expect(await statuses(form)).toEqual(["kept"]);
});

test("nobody reaches the events of another workspace", async () => {
  const form = await makeForm();
  await send(form, "a");
  await resume(form);
  const [run] = await runsOf(db(), form);
  const workspaceId = await makeWorkspace(db());
  const theirs = { workspaceId, workflowId: form.workflowId };
  expect(await listKeptEvents(db(), { workspaceId })).toEqual([]);
  expect(await listKeptEvents(db(), theirs)).toEqual([]);
  for (const chosen of [theirs, { ...theirs, runId: run?.id }]) {
    expect(await startKeptEvents(db(), chosen)).toBeNull();
    expect(await discardKeptEvents(db(), chosen)).toBe(0);
  }
  // Their own workflow does not lead to somebody else's event either.
  const own = await publish(db(), { workspaceId }, FORM);
  const mixed = { ...own, runId: run?.id };
  expect(await startKeptEvents(db(), mixed)).toEqual({ result: "too-late" });
  expect(await discardKeptEvents(db(), mixed)).toBe(0);
  expect(await statuses(form)).toEqual(["kept"]);
});

test("a person's pause keeps what was kept before", async () => {
  const form = await makeForm();
  await send(form, "a");
  await resume(form);
  await pauseWorkflow(db(), form);
  expect(await send(form, "b")).toBe("ignored");
  expect(await statuses(form)).toEqual(["kept"]);
  expect(await startKeptEvents(db(), form)).toEqual({ result: "stopped" });
});
