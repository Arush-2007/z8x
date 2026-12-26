import type { SavedStep } from "@z8x/core/contracts";
import { expect, test } from "vitest";
import { testDatabase } from "./database";

const database = testDatabase();

test("a saved step keeps the branch of every item, even with a sample", async () => {
  const db = database();
  const { id: workspaceId } = await db.workspace.create({
    data: { name: "Branches" },
  });
  const { id: workflowId } = await db.workflow.create({
    data: { workspaceId, name: "Work", draft: {} },
  });
  const { id: workflowVersionId } = await db.workflowVersion.create({
    data: { workspaceId, workflowId, number: 1, document: {} },
  });
  const { id: runId } = await db.run.create({
    data: {
      workspaceId,
      workflowId,
      workflowVersionId,
      startNode: "form",
      triggerData: [],
    },
  });

  const step: SavedStep = {
    stepId: "check",
    itemIndex: -1,
    status: "succeeded",
    output: { kind: "sample", items: [{}], count: 3 },
    origins: [[["form", 0]], [["form", 1]], [["form", 2]]],
    branches: ["true", "false", "true"],
    attempts: 1,
    error: null,
    failedSettings: null,
    startedAt: new Date("2027-01-01T09:00:00Z"),
    finishedAt: new Date("2027-01-01T09:00:01Z"),
  };
  await db.runStep.create({
    data: {
      workspaceId,
      runId,
      nodeId: step.stepId,
      status: step.status,
      output: step.output ?? undefined,
      itemOrigins: step.origins as [string, number][][],
      itemBranches: step.branches as (string | null)[],
      startedAt: step.startedAt,
      finishedAt: step.finishedAt,
    },
  });

  expect(await db.runStep.findFirst({ where: { runId } })).toMatchObject({
    output: step.output,
    itemOrigins: step.origins,
    itemBranches: step.branches,
    startedAt: step.startedAt,
    finishedAt: step.finishedAt,
  });
});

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
    // Empty for the ones about signing in, which belong to a person.
    "emails",
    "sessions",
    // Counts before anybody knows who it is, or whether they have an account.
    "sign_in_tries",
    "users",
    "verifications",
    // Counts for an internet address, before anybody knows who it is.
    "visitor_requests",
    "workers",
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
  const trigger = {
    workspaceId,
    workflowId,
    checkId,
    type: "sheet",
    version: 1,
    settings: {},
    startNode: "a",
  };
  await db.trigger.create({ data: trigger });
  await expect(db.trigger.create({ data: trigger })).rejects.toThrow(
    "Unique constraint",
  );
  const run = { workspaceId, workflowId, workflowVersionId, startNode: "a" };
  const { id: parentRunId } = await db.run.create({
    data: { ...run, triggerData: [], duplicateKey: "event-1" },
  });
  const { id: runId } = await db.run.create({
    data: { ...run, triggerData: [], parentRunId, splitItem: 0 },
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
  expect(await db.run.count({ where: { workspaceId } })).toBe(0);
  expect(await db.connection.count({ where: { workspaceId } })).toBe(0);
});
