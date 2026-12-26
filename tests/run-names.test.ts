import {
  answerApproval,
  listRuns,
  readRunProgress,
} from "@z8x/adapters/postgres";
import { postgresHistoryStore } from "@z8x/adapters/postgres/history";
import type { JsonObject, WorkflowDraft } from "@z8x/core/contracts";
import { startHistoryLoop } from "@z8x/core/history";
import { nodes } from "@z8x/nodes";
import { beforeEach, expect, onTestFinished, test } from "vitest";
import { until } from "./engine/setup";
import { orders, publishReal, type Step } from "./real-workflow";
import { realTest } from "./waiting-setup";

const t = realTest();
beforeEach(async () => {
  await t.db().workflow.deleteMany();
});

const publish = async (
  steps: Step[],
  lines: string[],
  runName?: WorkflowDraft["runName"],
) => publishReal(t.db(), await t.workspace(), steps, lines, { runName });

function startWriter() {
  const loop = startHistoryLoop({
    adapters: { history: postgresHistoryStore(t.db()), files: t.files },
    nodes,
    every: { write: 20, removeOld: 3_600_000 },
  });
  onTestFinished(async () => {
    loop.stop();
    await loop.finished;
  });
}

/** Waits until the history of every run is as far as the run. */
const allWritten = () =>
  until(async () => {
    const all = await t.db().run.findMany();
    return all.every(({ status, historyStatus }) => status === historyStatus);
  });

/** What each run goes by, in the order of their numbers. */
async function names(): Promise<(string | null)[]> {
  await allWritten();
  const lines = await t.db().runLine.findMany({ orderBy: { number: "asc" } });
  return lines.map(({ name }) => name);
}

const items = (...numbers: unknown[]): JsonObject[] =>
  numbers.map((number) => ({ body: { number } }) as JsonObject);

test("a run is named after the chosen value of what started it", async () => {
  const path = "body.number";
  const workflow = await publish([], [], { stepId: "order", path });
  startWriter();
  t.work();
  const given: [JsonObject[], string | null][] = [
    [items("Z-1110"), "Z-1110"],
    [items(2004), "2004"],
    [items(0), "0"],
    [items("  Asha\n Rao "), "Asha Rao"],
    [items(["red", "blue"]), "red, blue"],
    [
      items(...Array.from({ length: 15 }, (_, at) => `Z-${at}`)),
      "Z-0 and 14 more",
    ],
    [items("x".repeat(500)), "x".repeat(200)],
    // Half of an emoji and U+0000, which Postgres refuses.
    [items(`${"y".repeat(199)}😀`), "y".repeat(199)],
    // Without a value, it goes by its number.
    [items(""), null],
    [items("   "), null],
    [items(null), null],
    [[{ body: {} }], null],
    [items("", "second"), null],
    [[], null],
  ];
  for (const [start] of given) await t.ended(await t.start(workflow, start));
  const lines = await names();
  expect(
    lines.map((name) => name?.toWellFormed().replace("\uFFFD", "") ?? null),
  ).toEqual(given.map(([, name]) => name));
});

test("without a chosen value, runs have only their numbers", async () => {
  const workflow = await publish([], []);
  startWriter();
  t.work();
  await t.ended(await t.start(workflow, orders(1)));
  await t.ended(await t.start(workflow, orders(2)));
  expect(await names()).toEqual([null, null]);
});

test("a value of a later step counts, although no other step uses it", async () => {
  const text = "J-@<order.body.number>@";
  const workflow = await publish(
    [["card", "format-text", { text }]],
    ["order > card"],
    { stepId: "card", path: "text" },
  );
  startWriter();
  t.work();
  // More than the sample that is kept of what nobody uses.
  await t.ended(await t.start(workflow, orders(30)));
  await t.ended(await t.start(workflow, orders(1)));
  expect(await names()).toEqual(["J-1 and 29 more", "J-1"]);
});

test("a run that failed before it had the value goes by its number", async () => {
  const workflow = await publish(
    [
      ["call", "http-request", { method: "GET", url: "https://a.test" }],
      ["card", "format-text", { text: "J-1" }],
    ],
    ["order > call", "call > card"],
    { stepId: "card", path: "text" },
  );
  startWriter();
  t.work(() => ({ status: 404 }));
  await t.ended(await t.start(workflow, orders(1)));
  expect(await names()).toEqual([null]);
});

test("each run of a split has the value of its own item", async () => {
  const steps: Step[] = [
    ["note", "format-text", { text: "n@<order.body.number>@" }],
    ["split", "split-into-runs"],
    ["after", "format-text", { text: "a@<order.body.number>@" }],
  ];
  const lines = ["order > note", "note > split", "split > after"];
  startWriter();
  t.work();
  for (const [stepId, path, expected] of [
    ["order", "body.number", ["1 and 2 more", "1", "2", "3"]],
    ["note", "text", ["n1 and 2 more", "n1", "n2", "n3"]],
    ["split", "number", ["1 and 2 more", "1", "2", "3"]],
    // The run that was split never comes to this step.
    ["after", "text", [null, "a1", "a2", "a3"]],
  ] as const) {
    await t.db().workflow.deleteMany();
    const workflow = await publish(steps, lines, { stepId, path });
    await t.start(workflow, orders(3));
    await until(
      async () =>
        (await t.db().run.count({ where: { status: "succeeded" } })) === 4,
    );
    expect(await names(), stepId).toEqual(expected);
  }
});

test("a run that waits has its name already, and keeps it", async () => {
  const workflow = await publish(
    [
      ["ask", "approval", { question: "Fine?", text: "This", days: 2 }],
      ["done", "format-text", { text: "Done" }],
    ],
    ["order > ask", "ask:approved > done"],
    { stepId: "order", path: "body.number" },
  );
  startWriter();
  t.work();
  const id = await t.start(workflow, orders(1));
  await until(async () => (await t.db().approval.count()) === 1);
  expect(await names()).toEqual(["1"]);

  await t.db().runLine.updateMany({ data: { name: "As it was" } });
  const { id: approvalId } = await t.db().approval.findFirstOrThrow();
  await answerApproval(
    t.db(),
    { workspaceId: workflow.workspaceId, approvalId },
    { answer: "approved", texts: ["This"] },
  );
  await t.ended(id);
  expect(await names()).toEqual(["As it was"]);
});

test("the name is shown with the run, and only in its own workspace", async () => {
  const chosen = { stepId: "order", path: "body.number" };
  const mine = await publish([], [], chosen);
  const theirs = await publish([], [], chosen);
  t.work();
  const id = await t.start(mine, items(2004));
  await t.ended(id);
  await t.ended(await t.start(theirs, items("secret")));
  const shown = async ({ workspaceId }: { workspaceId: string }) => {
    const asked = { status: null, workflowId: null, page: 1, pageSize: 5 };
    const { runs } = await listRuns(t.db(), { workspaceId, ...asked });
    return runs.map(({ ownName, isNameComing }) => [ownName, isNameComing]);
  };
  expect(await shown(mine)).toEqual([[null, true]]);

  startWriter();
  await allWritten();
  expect(await shown(mine)).toEqual([["2004", false]]);
  expect(await shown(theirs)).toEqual([["secret", false]]);
  const { workspaceId } = mine;
  expect(
    await readRunProgress(t.db(), { workspaceId, runId: id }),
  ).toMatchObject({ ownName: "2004", isNameComing: false });

  await t.db().runLine.updateMany({ data: { name: null } });
  expect(await shown(mine)).toEqual([["#1", false]]);
});
