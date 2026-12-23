import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { localFileStore } from "@z8x/adapters/local";
import { runAgain, triggerStore } from "@z8x/adapters/postgres";
import type { FileStore } from "@z8x/core/contracts";
import { limits } from "@z8x/core/limits";
import { beforeEach, expect, onTestFinished, test, vi } from "vitest";
import { testDatabase } from "./database";
import {
  eventually,
  makeWorkspace,
  publish,
  type Scope,
  startLoop,
  testNodes,
} from "./trigger-setup";

const db = testDatabase();
const files = localFileStore(mkdtempSync(join(tmpdir(), "z8x-test-")));
beforeEach(async () => {
  await db().run.deleteMany();
});

const daysAgo = (days: number) => new Date(Date.now() - days * 86_400_000);
const old = daysAgo(limits.daysRunsAreKept + 1);
const recent = daysAgo(limits.daysRunsAreKept - 1);

const makeForm = async () =>
  publish(
    db(),
    { workspaceId: await makeWorkspace(db()) },
    { form: { type: "google-form" } },
  );

/** A run with a step whose output is in a file. */
async function addRun(
  { workspaceId, workflowId, versionId }: Scope & { versionId: string },
  finishedAt: Date | null,
  more: object = {},
) {
  const { id } = await db().run.create({
    data: {
      workspaceId,
      workflowId,
      workflowVersionId: versionId,
      startNode: "form",
      triggerData: [],
      createdAt: daysAgo(100),
      status: finishedAt ? "succeeded" : "waiting",
      wakeAt: daysAgo(-10),
      finishedAt,
      ...more,
    },
  });
  const key = `runs/${id}/big-1.json`;
  await files.save(workspaceId, key, {
    contentType: "application/json",
    data: new Uint8Array([1]),
  });
  await db().runStep.create({
    data: {
      workspaceId,
      runId: id,
      nodeId: "big",
      status: "succeeded",
      output: { kind: "file", key, count: 1 },
    },
  });
  return id;
}

const hasFile = async ({ workspaceId }: Scope, id: string) =>
  files.read(workspaceId, `runs/${id}/big-1.json`).then(
    () => true,
    () => false,
  );
const left = async () =>
  (await db().run.findMany({ select: { id: true } })).map(({ id }) => id);

/** What the worker does at its start, and then every hour. */
async function removeOldRuns(store: FileStore = files) {
  const triggers = triggerStore(db());
  const looked = Promise.withResolvers<void>();
  startLoop(db(), testNodes(), {
    files: store,
    triggers: {
      ...triggers,
      async oldRuns(look) {
        const found = await triggers.oldRuns(look);
        if (found.length === 0) looked.resolve();
        return found;
      },
    },
  });
  await looked.promise;
}

test("a run goes 30 days after its end, with its steps and files", async () => {
  const form = await makeForm();
  const other = await makeForm();
  const gone = [
    await addRun(form, old),
    await addRun(form, old, { status: "failed" }),
    await addRun(other, old, { status: "stopped" }),
  ];
  // The first two began long ago as well, and only their end counts.
  const kept = [
    await addRun(form, recent),
    await addRun(form, null),
    await addRun(other, null, { status: "paused" }),
  ];
  await removeOldRuns();
  expect((await left()).toSorted()).toEqual(kept.toSorted());
  expect(await db().runStep.count()).toBe(kept.length);
  for (const id of gone) {
    expect(await hasFile(form, id)).toBe(false);
    expect(await hasFile(other, id)).toBe(false);
  }
  expect(await hasFile(form, kept[0] ?? "")).toBe(true);
  expect(await db().workflow.count({ where: { id: form.workflowId } })).toBe(1);
});

test("a run that was split stays until all that came of it ended long ago", async () => {
  const form = await makeForm();
  const first = await addRun(form, old);
  const parts = [
    await addRun(form, old, { parentRunId: first, splitItem: 0 }),
    await addRun(form, old, { parentRunId: first, splitItem: 1 }),
  ];
  const last = await addRun(form, null, {
    parentRunId: parts[1],
    splitItem: 0,
  });
  await removeOldRuns();
  expect(await left()).toHaveLength(4);
  expect(await hasFile(form, first)).toBe(true);

  const end = (finishedAt: Date) =>
    db().run.update({
      where: { id: last },
      data: { status: "succeeded", finishedAt },
    });
  await end(recent);
  await removeOldRuns();
  expect(await left()).toHaveLength(4);

  await end(old);
  await removeOldRuns();
  expect(await left()).toEqual([]);
  for (const id of [first, ...parts, last]) {
    expect(await hasFile(form, id)).toBe(false);
  }
});

test("a run that a person started again stays while the new one needs it", async () => {
  const form = await makeForm();
  const first = await addRun(form, old);
  const again = async () => {
    const answer = await runAgain(db(), {
      workspaceId: form.workspaceId,
      runId: first,
    });
    return answer && "runId" in answer ? answer.runId : "";
  };
  const second = await again();
  const third = await again();
  const end = (id: string, finishedAt: Date) =>
    db().run.update({
      where: { id },
      data: { status: "succeeded", finishedAt },
    });
  // The third may skip items, if it cannot tell that these two were the same event.
  await end(second, old);
  await removeOldRuns();
  expect(await left()).toHaveLength(3);
  await end(third, old);
  await removeOldRuns();
  expect(await left()).toEqual([]);
});

test("a run whose first one is gone is still deleted", async () => {
  const form = await makeForm();
  await addRun(form, old, { repeatOf: crypto.randomUUID() });
  await removeOldRuns();
  expect(await left()).toEqual([]);
});

test("a long list goes in one round, also a large split", async () => {
  const form = await makeForm();
  const parent = await addRun(form, old);
  const run = {
    workspaceId: form.workspaceId,
    workflowId: form.workflowId,
    workflowVersionId: form.versionId,
    startNode: "form",
    triggerData: [],
    status: "succeeded" as const,
    finishedAt: old,
  };
  await db().run.createMany({
    data: [
      ...Array.from({ length: 1_000 }, (_, splitItem) => ({
        ...run,
        parentRunId: parent,
        splitItem,
      })),
      ...Array.from({ length: 300 }, () => run),
    ],
  });
  await removeOldRuns();
  expect(await left()).toEqual([]);
});

test("two workers at once do not get in each other's way", async () => {
  const errors = vi.spyOn(console, "error");
  onTestFinished(() => errors.mockRestore());
  const form = await makeForm();
  for (let at = 0; at < 60; at += 1) {
    const parent = await addRun(form, old);
    await addRun(form, old, { parentRunId: parent, splitItem: 0 });
  }
  await Promise.all([removeOldRuns(), removeOldRuns(), removeOldRuns()]);
  expect(await left()).toEqual([]);
  expect(errors).not.toHaveBeenCalled();
});

test("when a file cannot be removed, its run stays and is found again", async () => {
  const errors = vi.spyOn(console, "error").mockImplementation(() => {});
  onTestFinished(() => errors.mockRestore());
  const form = await makeForm();
  const id = await addRun(form, old);
  const broken: FileStore = {
    ...files,
    removeFolder: async () => {
      throw new Error("The files cannot be reached");
    },
  };
  startLoop(db(), testNodes(), { files: broken });
  await eventually(async () =>
    expect(errors).toHaveBeenCalledWith(
      "Could not remove old runs:",
      "The files cannot be reached",
    ),
  );
  expect(await left()).toEqual([id]);

  await removeOldRuns();
  expect(await left()).toEqual([]);
  expect(await hasFile(form, id)).toBe(false);
});
