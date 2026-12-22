import { expect, test } from "vitest";
import { testDatabase } from "./database";

const database = testDatabase();

test("every customer table has a workspace_id", async () => {
  const tables = await database().$queryRaw<{ name: string }[]>`
    SELECT t.table_name AS name FROM information_schema.tables t
    WHERE t.table_schema = 'public' AND NOT EXISTS (
      SELECT 1 FROM information_schema.columns c
      WHERE c.table_schema = 'public' AND c.table_name = t.table_name
        AND c.column_name = 'workspace_id' AND c.is_nullable = 'NO')
    ORDER BY 1`;
  expect(tables.map(({ name }) => name)).toEqual([
    "accounts",
    "sessions",
    "users",
    "verifications",
    "workspaces",
  ]);
});

test("a workspace with work in it can be deleted, and leaves nothing", async () => {
  const db = database();
  const { id: workspaceId } = await db.workspace.create({
    data: { name: "Leaving" },
  });
  const { id: workflowId } = await db.workflow.create({
    data: { workspaceId, name: "Work", draft: {} },
  });
  const { id: workflowVersionId } = await db.workflowVersion.create({
    data: { workspaceId, workflowId, number: 1, document: {} },
  });
  await db.workflow.update({
    where: { id: workflowId },
    data: { activeVersionId: workflowVersionId },
  });
  const { id: connectionId } = await db.connection.create({
    data: {
      workspaceId,
      app: "google",
      name: "Sheets",
      encryptedData: new Uint8Array([1]),
      lockedKey: new Uint8Array([2]),
      masterKeyVersion: "1",
    },
  });
  const { id: checkId } = await db.check.create({
    data: { workspaceId, connectionId, resource: "google-sheets:1" },
  });
  await db.trigger.create({
    data: {
      workspaceId,
      workflowId,
      checkId,
      type: "sheet",
      settings: {},
      startNode: "a",
    },
  });
  const run = { workspaceId, workflowId, workflowVersionId, startNode: "a" };
  const { id: parentRunId } = await db.run.create({
    data: { ...run, triggerData: [], duplicateKey: "event-1" },
  });
  const { id: runId } = await db.run.create({
    data: { ...run, triggerData: [], parentRunId },
  });
  await db.runStep.create({
    data: { workspaceId, runId, nodeId: "a", status: "succeeded" },
  });

  await expect(
    db.run.create({
      data: { ...run, triggerData: [], duplicateKey: "event-1" },
    }),
  ).rejects.toThrow("Unique constraint");

  await db.workspace.delete({ where: { id: workspaceId } });
  expect(await db.run.count()).toBe(0);
  expect(await db.connection.count()).toBe(0);
});
