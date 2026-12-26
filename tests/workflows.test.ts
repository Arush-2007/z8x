import {
  copyWorkflow,
  createWorkflow,
  deleteWorkflow,
  listWorkflows,
  readWorkflow,
  renameWorkflow,
} from "@z8x/adapters/postgres";
import { beforeEach, expect, test } from "vitest";
import { testDatabase } from "./database";
import { makeWorkspace, publish } from "./trigger-setup";

const database = testDatabase();
let workspaceId = "";

beforeEach(async () => {
  workspaceId = await makeWorkspace(database());
});

const create = async (name: string, owner = workspaceId) => {
  const { id } = await createWorkflow(database(), { workspaceId: owner, name });
  return id;
};
const list = (
  asked: {
    isClosed?: boolean;
    search?: string;
    page?: number;
    owner?: string;
  } = {},
) =>
  listWorkflows(database(), {
    workspaceId: asked.owner ?? workspaceId,
    isClosed: asked.isClosed ?? false,
    search: asked.search ?? "",
    page: asked.page ?? 1,
    pageSize: 2,
  });
const names = async (search: string) =>
  (await list({ search })).workflows.map(({ name }) => name).sort();

test("a new workflow is empty and not published", async () => {
  const workflowId = await create("Unpaid bills");
  expect(
    await readWorkflow(database(), { workspaceId, workflowId }),
  ).toMatchObject({ name: "Unpaid bills", isPublished: false });
  expect(
    await database().workflow.findUniqueOrThrow({ where: { id: workflowId } }),
  ).toMatchObject({ draft: { inputs: [], steps: [], lines: [] } });
});

test("the list has pages, with the last change first", async () => {
  const first = await create("One");
  await create("Two");
  await create("Three");
  await renameWorkflow(database(), {
    workspaceId,
    workflowId: first,
    name: "One again",
  });

  const page = async (asked: number) => {
    const { workflows, page, pages } = await list({ page: asked });
    return { page, pages, names: workflows.map(({ name }) => name) };
  };
  expect(await page(1)).toEqual({
    page: 1,
    pages: 2,
    names: ["One again", "Three"],
  });
  expect(await page(2)).toEqual({ page: 2, pages: 2, names: ["Two"] });
  // The last one on a page was deleted, or somebody typed the address.
  expect(await page(99)).toEqual({ page: 2, pages: 2, names: ["Two"] });
  expect(await page(-1)).toMatchObject({ page: 1 });
});

test("an empty list has one page", async () => {
  expect(await list()).toEqual({
    workflows: [],
    page: 1,
    pages: 1,
    current: 0,
    closed: 0,
  });
});

test("a search finds exactly what was typed, in any case", async () => {
  await create("Send 50% offer");
  await create("send_receipt");
  await create("Send C:\\files");
  expect(await names("SEND_")).toEqual(["send_receipt"]);
  expect(await names("50%")).toEqual(["Send 50% offer"]);
  expect(await names("c:\\")).toEqual(["Send C:\\files"]);
  expect(await names("receipt\0")).toEqual(["send_receipt"]);
  expect(await names("nothing")).toEqual([]);
});

test("a copy has the draft of the original, a new name, and is not published", async () => {
  const { workflowId } = await publish(
    database(),
    { workspaceId },
    { form: { type: "google-form" } },
  );
  await database().workflow.update({
    where: { id: workflowId },
    data: { name: "Leads", runsAtOnce: 3 },
  });

  const copy = await copyWorkflow(database(), { workspaceId, workflowId });
  expect(copy?.name).toBe("Leads.2");
  const [original, copied] = await Promise.all(
    [workflowId, copy?.id].map((id) =>
      database().workflow.findUniqueOrThrow({
        where: { id },
        include: { triggers: true, versions: true },
      }),
    ),
  );
  expect(original?.activeVersionId).not.toBeNull();
  expect(copied).toMatchObject({
    workspaceId,
    draft: original?.draft,
    runsAtOnce: 3,
    activeVersionId: null,
    triggers: [],
    versions: [],
  });

  const place = { workspaceId, workflowId: copy?.id ?? "" };
  expect((await copyWorkflow(database(), place))?.name).toBe("Leads.3");
});

test("deleting a workflow takes its versions, triggers and runs with it", async () => {
  const { workflowId, versionId } = await publish(
    database(),
    { workspaceId },
    { form: { type: "google-form" } },
  );
  const ofRun = { workspaceId, workflowId, workflowVersionId: versionId };
  const parent = await database().run.create({
    data: { ...ofRun, startNode: "form", triggerData: [] },
  });
  await database().run.create({
    data: {
      ...ofRun,
      startNode: "form",
      triggerData: [],
      parentRunId: parent.id,
    },
  });
  await database().runStep.create({
    data: { workspaceId, runId: parent.id, nodeId: "a", status: "succeeded" },
  });
  const other = await create("Other");

  const place = { workspaceId, workflowId };
  expect(await deleteWorkflow(database(), place)).toBe(true);
  expect(await deleteWorkflow(database(), place)).toBe(false);
  const where = { workspaceId };
  expect(await database().workflowVersion.count({ where })).toBe(0);
  expect(await database().trigger.count({ where })).toBe(0);
  expect(await database().run.count({ where })).toBe(0);
  expect(await database().runStep.count({ where })).toBe(0);
  expect((await list()).workflows.map(({ id }) => id)).toEqual([other]);
});

test("a workspace cannot see or change the workflows of another", async () => {
  const { workflowId, versionId } = await publish(
    database(),
    { workspaceId },
    { form: { type: "google-form" } },
  );
  await database().run.create({
    data: {
      workspaceId,
      workflowId,
      workflowVersionId: versionId,
      startNode: "form",
      triggerData: [],
    },
  });
  const other = await makeWorkspace(database());
  const place = { workspaceId: other, workflowId };

  expect((await list({ owner: other })).workflows).toEqual([]);
  expect((await list({ owner: other, search: "Test" })).workflows).toEqual([]);
  expect(await readWorkflow(database(), place)).toBeNull();
  expect(await renameWorkflow(database(), { ...place, name: "Mine" })).toBe(
    false,
  );
  expect(await copyWorkflow(database(), place)).toBeNull();
  expect(await deleteWorkflow(database(), place)).toBe(false);

  // Nothing of it changed, not even its triggers and runs.
  expect(
    await database().workflow.findUniqueOrThrow({
      where: { id: workflowId },
      include: { triggers: true, runs: true },
    }),
  ).toMatchObject({ name: "Test", triggers: [{}], runs: [{}] });

  // A copy's number does not tell what the other workspace has.
  await create("Test.2");
  const mine = { workspaceId: other, workflowId: await create("Test", other) };
  expect((await copyWorkflow(database(), mine))?.name).toBe("Test.2");
});

test("an id that is no id is not found", async () => {
  const place = { workspaceId, workflowId: "../new" };
  expect(await readWorkflow(database(), place)).toBeNull();
  expect(await renameWorkflow(database(), { ...place, name: "A" })).toBe(false);
  expect(await copyWorkflow(database(), place)).toBeNull();
  expect(await deleteWorkflow(database(), place)).toBe(false);
});
