import {
  type Database,
  readWorkflowVersion,
  saveWorkflowVersion,
} from "@z8x/adapters/postgres";
import { type WorkflowDraft, workflowDraft } from "@z8x/core/contracts";
import { prepareVersion } from "@z8x/core/references";
import { nodes } from "@z8x/nodes";
import { expect, test } from "vitest";
import { testDatabase } from "./database";

const database = testDatabase();

const draft: WorkflowDraft = workflowDraft.parse({
  inputs: [{ name: "shop", label: "Shop", kind: "text", value: "Asha Motors" }],
  steps: [
    {
      id: "greet",
      name: "Greet",
      type: "format-text",
      version: 1,
      settings: { text: "Welcome to @<inputs.shop>@" },
    },
    {
      id: "shout",
      name: "Shout",
      type: "format-text",
      version: 1,
      settings: { text: "@<greet.text>@!", change: "upper" },
    },
  ],
  lines: [{ from: "greet", to: "shout" }],
});
const document = prepareVersion(draft, nodes);

async function makeWorkflow(db: Database) {
  const { id: workspaceId } = await db.workspace.create({
    data: { name: "Test" },
  });
  const { id: workflowId } = await db.workflow.create({
    data: { workspaceId, name: "Greeting", draft },
  });
  return { workspaceId, workflowId };
}

async function publish(
  scope: { workspaceId: string; workflowId: string },
  isPrivate = false,
) {
  const saved = await saveWorkflowVersion(database(), {
    ...scope,
    document,
    isPrivate,
    nodes,
  });
  if (!saved) throw new Error("The workflow was not found");
  return saved;
}

const activeVersion = async (id: string) =>
  (await database().workflow.findUniqueOrThrow({ where: { id } }))
    .activeVersionId;

test("saves a published version and reads the same document back", async () => {
  const scope = await makeWorkflow(database());
  const saved = await publish(scope);

  expect(
    await readWorkflowVersion(database(), {
      workspaceId: scope.workspaceId,
      versionId: saved.id,
    }),
  ).toEqual({
    id: saved.id,
    workflowId: scope.workflowId,
    number: 1,
    isPrivate: false,
    document: { ...draft, usedBy: { greet: ["shout"] } },
  });
  expect(await activeVersion(scope.workflowId)).toBe(saved.id);
});

test("a private version does not replace the published one", async () => {
  const scope = await makeWorkflow(database());
  const published = await publish(scope);
  const test = await publish(scope, true);

  expect(test.number).toBe(2);
  expect(await activeVersion(scope.workflowId)).toBe(published.id);
});

test("people who publish together get different numbers", async () => {
  const scope = await makeWorkflow(database());
  const saved = await Promise.all([1, 2, 3, 4, 5].map(() => publish(scope)));
  expect(saved.map(({ number }) => number).sort()).toEqual([1, 2, 3, 4, 5]);
});

test("a saved version cannot be changed", async () => {
  const { id } = await publish(await makeWorkflow(database()));
  await expect(
    database().workflowVersion.update({
      where: { id },
      data: { document: {} },
    }),
  ).rejects.toThrow("never changes");
});

test("one workspace cannot read or publish the other's workflow", async () => {
  const ours = await makeWorkflow(database());
  const theirs = await makeWorkflow(database());
  const version = await publish(theirs);

  expect(
    await readWorkflowVersion(database(), {
      workspaceId: ours.workspaceId,
      versionId: version.id,
    }),
  ).toBeNull();
  expect(
    await saveWorkflowVersion(database(), {
      workspaceId: ours.workspaceId,
      workflowId: theirs.workflowId,
      document,
      isPrivate: false,
      nodes,
    }),
  ).toBeNull();
  expect(await activeVersion(theirs.workflowId)).toBe(version.id);
});
