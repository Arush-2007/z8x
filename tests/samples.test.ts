import { readSamples } from "@z8x/adapters/postgres";
import { ANSWER_LOST, type JsonObject } from "@z8x/core/contracts";
import { nodes } from "@z8x/nodes";
import { expect, test } from "vitest";
import { testDatabase } from "./database";
import { makeWorkspace, publish, type Scope } from "./trigger-setup";

const database = testDatabase();

const newWorkflow = async () =>
  publish(
    database(),
    { workspaceId: await makeWorkspace(database()) },
    { begin: { type: "manual-trigger" } },
    { nodes },
  );

let minute = 0;

/** A finished run, newer than all before it. Rows are `[step, item, output]`. */
async function addRun(
  { versionId, ...scope }: Scope & { versionId: string },
  triggerData: JsonObject[],
  rows: [string, number, JsonObject | null][] = [],
  status: "succeeded" | "failed" = "succeeded",
) {
  const { id: runId } = await database().run.create({
    data: {
      ...scope,
      workflowVersionId: versionId,
      startNode: "begin",
      triggerData,
      status: "succeeded",
      createdAt: new Date(Date.UTC(2027, 0, 1, 0, ++minute)),
    },
  });
  await database().runStep.createMany({
    data: rows.map(([nodeId, itemIndex, output]) => ({
      workspaceId: scope.workspaceId,
      runId,
      nodeId,
      itemIndex,
      status,
      ...(output ? { output } : {}),
    })),
  });
}

const full = (...items: JsonObject[]) => ({ kind: "full", items });

test("reads what a trigger, a step and a step that sends gave", async () => {
  const scope = await newWorkflow();
  await addRun(
    scope,
    [{ order: 1 }],
    [
      ["add", -1, full({ sum: 1 })],
      // Nothing in its own row. Each item that was sent has one.
      ["send", -1, null],
      ["send", 0, full({ status: 200 })],
      ["send", 1, full({ status: 201 })],
    ],
  );
  await addRun(
    scope,
    [{ order: 2 }],
    [
      [
        "add",
        -1,
        {
          kind: "sample",
          count: 9,
          items: [1, 2, 3, 4].map((sum) => ({ sum })),
        },
      ],
    ],
  );

  const steps = ["begin", "add", "send", "never"];
  const samples = await readSamples(database(), scope, steps);
  expect(Object.fromEntries(samples ?? [])).toEqual({
    // The newest first.
    begin: { items: [{ order: 2 }, { order: 1 }], isTooLarge: false },
    add: {
      items: [{ sum: 1 }, { sum: 2 }, { sum: 3 }, { sum: 1 }],
      isTooLarge: false,
    },
    send: { items: [{ status: 200 }, { status: 201 }], isTooLarge: false },
  });
  // Only what was asked for.
  expect([
    ...((await readSamples(database(), scope, ["add"])) ?? new Map()).keys(),
  ]).toEqual(["add"]);
});

test("says that an output was too large for its row", async () => {
  const scope = await newWorkflow();
  await addRun(
    scope,
    [{}],
    [["big", -1, { kind: "file", key: "runs/1/big.json", count: 1 }]],
  );
  const samples = await readSamples(database(), scope, ["big"]);
  expect(samples?.get("big")).toEqual({ items: [], isTooLarge: true });
});

test("leaves out what a person said had arrived, and takes others instead", async () => {
  const scope = await newWorkflow();
  const lost = (item: number): [string, number, JsonObject] => [
    "send",
    item,
    full({ [ANSWER_LOST]: true }),
  ];
  await addRun(scope, [{}], [["send", 0, full({ status: 200 })]]);
  // More of them than the rows that are read of one step.
  await addRun(
    scope,
    [{}],
    [
      ...[0, 1, 2, 3, 4, 5].map(lost),
      ["send", 6, full({ status: 201 })],
      ["only-lost", 0, full({ [ANSWER_LOST]: true })],
    ],
  );
  const samples = await readSamples(database(), scope, ["send", "only-lost"]);
  expect(Object.fromEntries(samples ?? [])).toEqual({
    send: { items: [{ status: 201 }, { status: 200 }], isTooLarge: false },
  });
});

test("a step that failed gave nothing, and old runs do not count", async () => {
  const scope = await newWorkflow();
  await addRun(scope, [{}], [["old", -1, full({ a: 1 })]]);
  for (let run = 0; run < 10; run++) {
    await addRun(scope, [{}], [["bad", -1, full({ a: 1 })]], "failed");
  }
  const samples = await readSamples(database(), scope, ["old", "bad"]);
  expect(samples?.size).toBe(0);
});

test("another workspace cannot read them", async () => {
  const [scope, other] = [await newWorkflow(), await newWorkflow()];
  await addRun(scope, [{ secret: 1 }], [["add", -1, full({ secret: 1 })]]);
  const { workspaceId } = other;
  const asked = ["begin", "add"];
  expect(
    await readSamples(
      database(),
      { workspaceId, workflowId: scope.workflowId },
      asked,
    ),
  ).toBeNull();
  expect((await readSamples(database(), other, asked))?.size).toBe(0);
  const nonsense = { workspaceId, workflowId: "no id" };
  expect(await readSamples(database(), nonsense, asked)).toBeNull();
});

test("many runs of one split do not hide what came before it", async () => {
  const scope = await newWorkflow();
  await addRun(scope, [{ order: 1 }], [["add", -1, full({ sum: 1 })]]);
  const { id: parentRunId } = await database().run.findFirstOrThrow({
    where: { workflowId: scope.workflowId },
  });
  const { versionId, ...ids } = scope;
  await database().run.createMany({
    data: Array.from({ length: 30 }, (_, splitItem) => ({
      ...ids,
      workflowVersionId: versionId,
      startNode: "split",
      triggerData: [{ number: splitItem + 1 }],
      parentRunId,
      splitItem,
      createdAt: new Date(Date.UTC(2027, 0, 2)),
    })),
  });
  const samples = await readSamples(database(), scope, ["add", "split"]);
  expect(samples?.get("add")?.items).toEqual([{ sum: 1 }]);
  expect(samples?.get("split")?.items).toHaveLength(5);
});
