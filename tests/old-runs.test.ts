import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { localFileStore } from "@z8x/adapters/local";
import { runAgain, triggerStore } from "@z8x/adapters/postgres";
import type { FileStore } from "@z8x/core/contracts";
import { readMoment } from "@z8x/core/dates";
import { limits } from "@z8x/core/limits";
import { nodes } from "@z8x/nodes";
import { beforeEach, expect, onTestFinished, test, vi } from "vitest";
import { removeOldRuns as removeRuns } from "../packages/core/triggers/old-runs";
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
/** So many days before the end of the last month that is not kept, or earlier. */
const older = (days: number) => {
  const now = new Date();
  const month = now.getUTCMonth() - limits.monthsRunsAreKept;
  return new Date(Date.UTC(now.getUTCFullYear(), month, -days));
};
const old = older(1);
const recent = daysAgo(1);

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
      createdAt: daysAgo(200),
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

/** Stands for the history loop, without which no run is deleted. */
const writeHistory = () =>
  db().$executeRaw`UPDATE runs SET history_status = status`;

/** What the worker does at its start, and then every hour. */
async function removeOldRuns(store: FileStore = files) {
  await writeHistory();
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

test("a run goes with the month of its end, with its steps and files", async () => {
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

test("a run stays until its history is written, with all that came of it", async () => {
  const form = await makeForm();
  const first = await addRun(form, old);
  const part = await addRun(form, old, { parentRunId: first, splitItem: 0 });
  const again = await addRun(form, old, { repeatOf: first });
  const written = await addRun(form, old);
  await writeHistory();
  // The worker took it once more after its history was written.
  for (const id of [part, again]) {
    await db().run.update({ where: { id }, data: { historyStatus: null } });
    await removeRuns({ files, triggers: triggerStore(db()) }, () => false);
    expect((await left()).toSorted()).toEqual([first, part, again].toSorted());
    expect(await left()).not.toContain(written);
    await writeHistory();
  }
  await removeOldRuns();
  expect(await left()).toEqual([]);
});

test("a run that a person started again stays while the new one needs it", async () => {
  const form = await makeForm();
  const first = await addRun(form, recent);
  const press = () =>
    runAgain(db(), { workspaceId: form.workspaceId, runId: first, nodes });
  const again = async () => {
    const answer = await press();
    return answer && "runId" in answer ? answer.runId : "";
  };
  const second = await again();
  const third = await again();
  const end = (id: string, finishedAt: Date) =>
    db().run.update({
      where: { id },
      data: { status: "succeeded", finishedAt },
    });
  await end(first, old);
  // The worker may be about to delete it.
  expect(await press()).toEqual({ result: "too-old" });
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

test("months begin and end on the clocks of each workspace", async () => {
  // The first and nearly the last ones in the world that reach a month.
  for (const timeZone of ["Pacific/Kiritimati", "Pacific/Niue"]) {
    const form = await makeForm();
    await db().workspace.update({
      where: { id: form.workspaceId },
      data: { timeZone },
    });
    const month = new Date().toLocaleDateString("en-CA", { timeZone });
    const kept = new Date(`${month.slice(0, 7)}-01T00:00:00Z`);
    kept.setUTCMonth(kept.getUTCMonth() - limits.monthsRunsAreKept);
    const start = readMoment(kept.toISOString().slice(0, 10), timeZone);
    const at = start?.getTime() ?? 0;
    await addRun(form, new Date(at - 1_000));
    const first = await addRun(form, new Date(at));
    await removeOldRuns();
    expect(await left()).toEqual([first]);
    await db().run.deleteMany();
  }
});

test("what cannot be deleted stays, and holds up nothing else", async () => {
  const [mine, theirs] = [await makeForm(), await makeForm()];
  // The oldest come first, so these are before all the others.
  const badFolder = await addRun(mine, older(4));
  const badRow = await addRun(mine, older(3));
  const parent = await addRun(mine, older(2));
  const badPart = await addRun(mine, old, {
    parentRunId: parent,
    splitItem: 0,
  });
  for (let at = 0; at < 60; at += 1) await addRun(theirs, old);

  const triggers = triggerStore(db());
  await writeHistory();
  const round = removeRuns(
    {
      triggers: {
        ...triggers,
        async deleteRuns(ids) {
          if (ids.includes(badRow)) throw new Error("It took too long");
          await triggers.deleteRuns(ids);
        },
      },
      files: {
        ...files,
        async removeFolder(workspaceId, folder) {
          if (folder.includes(badFolder) || folder.includes(badPart)) {
            throw new Error("The folder is locked");
          }
          await files.removeFolder(workspaceId, folder);
        },
      },
    },
    () => false,
  );
  await expect(round).rejects.toThrow("The folder is locked");
  expect((await left()).toSorted()).toEqual(
    [badFolder, badRow, parent, badPart].toSorted(),
  );
  await removeOldRuns();
  expect(await left()).toEqual([]);
});

test("a worker that stops deletes no more than what it has begun", async () => {
  const form = await makeForm();
  const parent = await addRun(form, older(3));
  await db().run.createMany({
    data: Array.from({ length: 250 }, (_, splitItem) => ({
      workspaceId: form.workspaceId,
      workflowId: form.workflowId,
      workflowVersionId: form.versionId,
      startNode: "form",
      triggerData: [],
      status: "succeeded" as const,
      finishedAt: old,
      parentRunId: parent,
      splitItem,
    })),
  });
  await addRun(form, old);
  const triggers = triggerStore(db());
  let isStopping = false;
  await writeHistory();
  await removeRuns(
    {
      files,
      triggers: {
        ...triggers,
        async deleteRuns(ids) {
          await triggers.deleteRuns(ids);
          isStopping = true;
        },
      },
    },
    () => isStopping,
  );
  expect(await left()).toHaveLength(152);
  // The next worker goes on.
  await removeOldRuns();
  expect(await left()).toEqual([]);
});

test("the worker says it when a file cannot be removed", async () => {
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
  await writeHistory();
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
