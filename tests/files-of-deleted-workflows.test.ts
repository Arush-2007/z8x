import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { localFileStore } from "@z8x/adapters/local";
import { deleteWorkflow, triggerStore } from "@z8x/adapters/postgres";
import type { FileStore } from "@z8x/core/contracts";
import { expect, test } from "vitest";
import { folderOfRun } from "../packages/core/engine/outputs";
import { removeFilesOfDeletedRuns } from "../packages/core/triggers/deleted-runs";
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

/** A workflow with runs that each saved a file. */
async function makeWorkflow({ workspaceId = "", runs = 2 } = {}) {
  const form = await publish(
    db(),
    { workspaceId: workspaceId || (await makeWorkspace(db())) },
    { form: { type: "google-form" } },
  );
  const runIds: string[] = [];
  for (let at = 0; at < runs; at += 1) {
    const { id } = await db().run.create({
      data: {
        workspaceId: form.workspaceId,
        workflowId: form.workflowId,
        workflowVersionId: form.versionId,
        startNode: "form",
        triggerData: [],
        status: "succeeded",
        finishedAt: new Date(),
      },
    });
    await saveFile(form, id);
    runIds.push(id);
  }
  return { ...form, runIds };
}

const saveFile = ({ workspaceId }: Scope, runId: string, name = "big") =>
  files.save(workspaceId, `${folderOfRun(runId)}/${name}.json`, {
    contentType: "application/json",
    data: new Uint8Array([1]),
  });
const hasFile = ({ workspaceId }: Scope, runId: string, name = "big") =>
  files.read(workspaceId, `${folderOfRun(runId)}/${name}.json`).then(
    () => true,
    () => false,
  );

const anHourPasses = () =>
  db().$executeRaw`UPDATE files SET delete_at = delete_at - interval '1 hour'`;
const round = (store: FileStore = files) =>
  removeFilesOfDeletedRuns(
    { files: store, triggers: triggerStore(db()) },
    () => false,
  );

test("the files of a deleted workflow go after an hour, and no others", async () => {
  const deleted = await makeWorkflow();
  const kept = await makeWorkflow({ workspaceId: deleted.workspaceId });
  const [first = "", second = ""] = deleted.runIds;
  expect(await deleteWorkflow(db(), deleted)).toBe(true);

  await round();
  expect(await hasFile(deleted, first)).toBe(true);
  // A step that was working while the workflow was deleted.
  await saveFile(deleted, first, "late");

  await anHourPasses();
  startLoop(db(), testNodes(), { files });
  await eventually(async () => expect(await db().file.count()).toBe(0));
  expect(await hasFile(deleted, first)).toBe(false);
  expect(await hasFile(deleted, first, "late")).toBe(false);
  expect(await hasFile(deleted, second)).toBe(false);
  for (const id of kept.runIds) expect(await hasFile(kept, id)).toBe(true);
});

test("nobody can make the files of another workspace go", async () => {
  const theirs = await makeWorkflow();
  const workspaceId = await makeWorkspace(db());
  const { workflowId } = theirs;
  expect(await deleteWorkflow(db(), { workspaceId, workflowId })).toBe(false);
  expect(await db().file.count()).toBe(0);
  expect(await db().run.count({ where: { workflowId } })).toBe(2);
});

test("a folder that cannot be removed is tried again, and holds up nothing", async () => {
  // More than one look finds.
  const deleted = await makeWorkflow({ runs: 120 });
  const [bad = ""] = deleted.runIds;
  expect(await deleteWorkflow(db(), deleted)).toBe(true);
  await anHourPasses();
  await expect(
    round({
      ...files,
      async removeFolder(workspaceId, folder) {
        if (folder === folderOfRun(bad)) throw new Error("It is locked");
        await files.removeFolder(workspaceId, folder);
      },
    }),
  ).rejects.toThrow("It is locked");
  const left = await db().file.findMany({ select: { ownerId: true } });
  expect(left).toEqual([{ ownerId: bad }]);
  expect(await hasFile(deleted, bad)).toBe(true);

  await round();
  expect(await db().file.count()).toBe(0);
  expect(await hasFile(deleted, bad)).toBe(false);
});
