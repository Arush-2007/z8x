import { answerUnsure, stopRun } from "@z8x/adapters/postgres";
import type { JsonObject } from "@z8x/core/contracts";
import { NoAnswerError } from "@z8x/core/node-format";
import { nodes } from "@z8x/nodes";
import { afterAll, beforeAll, expect, test } from "vitest";
import { database } from "../apps/web/database";
import { readRunView } from "../apps/web/runs/run-view";
import { type Items, readStepData } from "../apps/web/runs/step-data";
import { type Answer, engineTest } from "./engine/setup";
import {
  numberIn,
  orders,
  post,
  publishReal,
  type Step,
} from "./real-workflow";

const t = engineTest();
beforeAll(async () => {
  await t.findUrl();
  // The web app's own code reads this database.
  process.env.DATABASE_URL = t.databaseUrl();
});
let worker: ReturnType<typeof t.worker> | undefined;
afterAll(async () => {
  worker?.stop();
  await worker?.finished;
  await database().$disconnect();
});

/** Runs real nodes to the end. */
async function runOf(
  steps: Step[],
  lines: string[],
  answer: Answer,
  triggerData: JsonObject[],
) {
  const workspaceId = await t.workspace();
  const workflow = await publishReal(t.database(), workspaceId, steps, lines);
  const { id: runId } = await t.database().run.create({
    data: { ...workflow, triggerData },
  });
  worker?.stop();
  await worker?.finished;
  worker = t.worker({ answer, nodes });
  await t.settled([runId]);
  const scope = { workspaceId, runId };
  return {
    ...scope,
    view: async () => {
      const read = await readRunView(scope);
      if (!read) throw new Error("There is a run");
      return read.view;
    },
    step: async (id: string) => {
      const data = await readStepData(scope, id);
      if (!data) throw new Error(`There is a step “${id}”`);
      return data;
    },
  };
}

test("shows the values that a step used, and what it gave by field", async () => {
  const r = await runOf(
    [post("bank")],
    ["order > bank"],
    (request) => ({ body: { paid: numberIn(request) } }),
    orders(30),
  );
  expect(await r.view()).toMatchObject({
    statusName: "Success",
    isOver: true,
    skipped: [],
    steps: [
      { name: "Order", nodeName: "Webhook Trigger", state: "success" },
      { name: "Step_bank", nodeName: "HTTP Request", state: "success" },
    ],
  });

  const started = await r.step("order");
  expect(started).toMatchObject({
    input: { kind: "start" },
    output: { count: 30 },
  });

  const { input, output, failed } = await r.step("bank");
  if (input.kind !== "sources") throw new Error("Its settings are not saved");
  const [order, inputs] = input.sources;
  expect(order).toMatchObject({ name: "Order", count: 30 });
  // Only the first 20 are shown.
  expect(order?.rows).toHaveLength(20);
  expect(order?.rows[19]).toEqual([20]);
  expect(order?.raw[0]).toEqual({ "body.number": 1 });
  expect(inputs).toMatchObject({
    name: "Workflow inputs",
    columns: ["Shop"],
    rows: [["Pune"]],
    count: 1,
  });
  if (typeof output !== "object") throw new Error("It has an output");
  expect(output).toMatchObject({ count: 30 });
  expect(output?.columns).toEqual([
    "Status code",
    "Response headers",
    "Response body",
  ]);
  expect(output?.rows).toHaveLength(20);
  expect(output?.rows[4]).toEqual([200, {}, { paid: 5 }]);
  expect(failed).toEqual([]);
});

test("a step whose items partly failed says so and lists them", async () => {
  const r = await runOf(
    [post("bank"), post("later")],
    ["order > bank", "bank > later"],
    (request) => ({
      status:
        request.url.includes("bank") && numberIn(request) === 2 ? 400 : 200,
    }),
    orders(3),
  );
  const view = await r.view();
  expect(view.statusName).toBe("Done with errors");
  expect(view.steps[1]).toMatchObject({ state: "error", hasFailedItems: true });
  expect(view.steps[2]).toMatchObject({ state: "success" });

  const { output, failed, failedCount } = await r.step("bank");
  expect(output).toMatchObject({ count: 2 });
  expect(failedCount).toBe(1);
  expect(failed).toMatchObject([
    { itemIndex: 1, error: expect.stringContaining("400") },
  ]);
  // A failed step keeps the exact settings.
  expect(failed[0]?.settings).toMatchObject({
    columns: expect.arrayContaining(["Endpoint URL", "Request Body"]),
    count: 1,
  });
  expect(failed[0]?.sources).toEqual([]);
  // The later step got the other two.
  const later = await r.step("later");
  expect(later.input).toMatchObject({
    sources: [{ rows: [[1], [3]], count: 2 }, {}],
  });
});

test("steps that a run did not reach are apart, and names replace ids", async () => {
  const isBig = {
    id: "big",
    name: "Big",
    value: "@<order.body.number>@",
    operator: "greater_than",
    compareTo: "5",
  };
  const r = await runOf(
    [["size", "switch", { cases: [isBig] }], post("bank")],
    ["order > size", "size:big > bank"],
    () => ({}),
    orders(1),
  );
  const view = await r.view();
  expect(view.steps.map(({ id }) => id)).toEqual(["order", "size"]);
  expect(view.skipped).toEqual([{ id: "bank", name: "Step_bank" }]);
});

test("an item in doubt shows its values, also after a crash", async () => {
  const r = await runOf(
    [post("bank")],
    ["order > bank"],
    (request) => {
      if (numberIn(request) === 2) throw new NoAnswerError("No answer came");
      return {};
    },
    orders(3),
  );
  expect(await r.view()).toMatchObject({
    statusName: "Paused",
    isOver: false,
    needsSignIn: false,
    steps: [{}, { state: "waiting", unsure: 1, error: "No answer came" }],
  });
  const before = await r.step("bank");
  expect(before.unsure).toMatchObject([{ itemIndex: 1 }]);

  // A worker that died could not save the settings.
  await t.database().$executeRaw`
    UPDATE run_steps SET failed_settings = NULL
    WHERE run_id = ${r.runId}::uuid`;
  const { unsure } = await r.step("bank");
  expect(unsure).toMatchObject([
    {
      itemIndex: 1,
      settings: null,
      sources: [
        { name: "Order", rows: [[2]] },
        { name: "Workflow inputs", rows: [["Pune"]] },
      ],
    },
  ]);

  const answer = { stepId: "bank", itemIndex: 1, answer: "arrived" } as const;
  expect(await answerUnsure(t.database(), { ...r, ...answer })).toBe("goes-on");
  await t.settled([r.runId]);
  // The answer of the app that nobody knows is no field of its own.
  const { output } = await r.step("bank");
  expect(output).toMatchObject({
    count: 3,
    unknown: 1,
    raw: [{ status: 200 }, null, { status: 200 }],
  });
  // The others keep their places.
  expect((output as Items).rows).toHaveLength(3);
  expect(JSON.stringify(await r.step("bank"))).not.toContain("answer-lost");
});

test("an output in a file is too large to show, and so is what came of it", async () => {
  const r = await runOf(
    [
      ["find", "http-request", { method: "GET", url: "https://find.test" }],
      ["text", "combine-items", { line: "@<find.body>@" }],
    ],
    ["order > find", "find > text"],
    () => ({ body: "x".repeat(300_000) }),
    orders(1),
  );
  expect((await r.view()).statusName).toBe("Success");
  expect((await r.step("find")).output).toBe("too-large");
  const { input, output } = await r.step("text");
  expect(output).toBe("too-large");
  expect(input).toMatchObject({ sources: [{ rows: [["Too large to show"]] }] });
});

test("after a stop, the item in doubt is still there to look at", async () => {
  const r = await runOf(
    [post("bank"), post("later")],
    ["order > bank", "bank > later"],
    async (request) => {
      const { id: runId, workspaceId } = await t
        .database()
        .run.findFirstOrThrow({ where: { status: "running" } });
      await stopRun(t.database(), { workspaceId, runId });
      if (numberIn(request) === 2) throw new NoAnswerError("No answer came");
      return {};
    },
    orders(3),
  );
  expect(await r.view()).toMatchObject({
    statusName: "Stopped",
    steps: [{}, { id: "bank", state: "error", wasCutOff: true, unsure: 1 }],
    skipped: [{ id: "later" }],
  });
  const { output, unsure } = await r.step("bank");
  expect(unsure).toMatchObject([{ itemIndex: 1, error: "No answer came" }]);
  expect(output).toMatchObject({ count: 2 });
});

test("what a dead worker was sending is in doubt after a stop", async () => {
  const workspaceId = await t.workspace();
  const workflow = await publishReal(
    t.database(),
    workspaceId,
    [post("bank"), post("later")],
    ["order > bank", "bank > later"],
  );
  const { id: runId } = await t.database().run.create({
    data: {
      ...workflow,
      triggerData: orders(5),
      status: "running",
      startedAt: new Date(),
      claimedBy: "a dead worker",
      claimExpiresAt: new Date(Date.now() + 60_000),
      inFlight: { stepId: "bank", itemIndexes: [1, 2, 3] },
    },
  });
  const scope = { workspaceId, runId };
  const row = { workspaceId, runId, nodeId: "bank" };
  await t.database().runStep.createMany({
    data: [
      {
        ...row,
        itemIndex: 0,
        status: "succeeded",
        output: { kind: "full", items: [{ status: 200 }] },
        itemOrigins: [[["order", 0]]],
      },
      // This one was being tried for the second time.
      {
        ...row,
        itemIndex: 2,
        status: "waiting",
        error: { kind: "temporary", message: "Too busy" },
      },
    ],
  });
  await t.database().run.update({
    where: { id: runId },
    data: { claimExpiresAt: new Date(0) },
  });
  expect(await stopRun(t.database(), scope)).toBe("stopped");

  expect((await readRunView(scope))?.view).toMatchObject({
    statusName: "Stopped",
    steps: [{}, { id: "bank", state: "error", wasCutOff: true, unsure: 3 }],
    skipped: [{ id: "later" }],
  });
  const data = await readStepData(scope, "bank");
  expect(data?.unsure).toMatchObject(
    [1, 2, 3].map((itemIndex) => ({
      itemIndex,
      error: expect.stringContaining("may or may not have arrived"),
      sources: [{ rows: [[itemIndex + 1]] }, {}],
    })),
  );
  expect(data?.output).toMatchObject({ count: 1 });
});

test("nobody reads a run or a step of another workspace", async () => {
  const r = await runOf(
    [post("bank")],
    ["order > bank"],
    () => ({}),
    orders(1),
  );
  const other = { workspaceId: await t.workspace(), runId: r.runId };
  expect(await readRunView(other)).toBeNull();
  expect(await readStepData(other, "bank")).toBeNull();
  expect(await readRunView({ ...other, runId: "no id" })).toBeNull();
  expect(await readStepData(r, "no step")).toBeNull();
});
