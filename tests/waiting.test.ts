import {
  answerApproval,
  pauseWorkflow,
  planResume,
  readApproval,
  resumeWorkflow,
  runAgain,
  stopRun,
} from "@z8x/adapters/postgres";
import type { JsonObject } from "@z8x/core/contracts";
import {
  type AnyNode,
  BusyError,
  nodeList,
  PermanentError,
} from "@z8x/core/node-format";
import { nodes } from "@z8x/nodes";
import { expect, test } from "vitest";
import { pause, until } from "./engine/setup";
import { orders, publishReal, type Step } from "./real-workflow";
import { outside, realTest } from "./waiting-setup";

const t = realTest();
const DAY = 86_400_000;

const send = (id: string, body: JsonObject): Step => [
  id,
  "http-request",
  { method: "POST", url: `https://${id}.test`, body },
];
const format = (id: string, text: string): Step => [
  id,
  "format-text",
  { text },
];

/** Follows up on an order after five days. */
const followUp = async () =>
  publishReal(
    t.db(),
    await t.workspace(),
    [
      format("note", "Order @<order.body.number>@"),
      ["sleep", "wait", { mode: "for", amount: 5, unit: "days" }],
      send("ask", { text: "@<note.text>@", since: "@<sleep.time>@" }),
    ],
    ["order > note", "note > sleep", "sleep > ask"],
  );

test("a wait of five days outlives the worker and a deploy that changed the code", async () => {
  const { sent, answer } = outside();
  const w = await followUp();
  const runId = await t.start(w, orders(2));
  t.work(answer);
  await t.settled([runId]);

  const asleep = await t.run(runId);
  expect(asleep).toMatchObject({ status: "waiting", claimedBy: null });
  expect(asleep.wakeAt.getTime()).toBeGreaterThan(Date.now() + 5 * DAY - 9_000);
  expect(asleep.wakeAt.getTime()).toBeLessThanOrEqual(Date.now() + 5 * DAY);
  await t.stopWorkers();

  // The new code would write another text, and would wait once more.
  const formatText = nodes.find("format-text", 1) as AnyNode;
  const changed = nodeList({
    ...Object.fromEntries(nodes.all.map((node) => [node.type, node])),
    "format-text": {
      ...formatText,
      run: ({ items }: Parameters<NonNullable<AnyNode["run"]>>[0]) => ({
        items: items.map((item) => item.output({ text: "changed" })),
      }),
    } as AnyNode,
  });
  t.work(answer, { nodes: changed });
  await pause(300);
  expect((await t.run(runId)).status).toBe("waiting");
  expect(sent).toEqual([]);

  await t.wakeNow(runId);
  await t.ended(runId);
  expect(await t.run(runId)).toMatchObject({ status: "succeeded" });
  expect(sent).toHaveLength(2);
  expect(sent[0]).toContain("Order 1");
  expect(sent[1]).toContain("Order 2");
  expect(await t.step(runId, "sleep")).toMatchObject({
    attempts: 1,
    waitedFor: "time",
  });
});

test("a step that failed before the worker changed still makes the run a failure", async () => {
  const w = await publishReal(
    t.db(),
    await t.workspace(),
    [
      send("page", { id: "@<order.body.number>@" }),
      ["sleep", "wait", { mode: "for", amount: 5, unit: "days" }],
      [
        "nothing",
        "condition",
        { value: "@<order.body.number>@", operator: "is_empty" },
      ],
      send("tell", { id: "@<order.body.number>@" }),
    ],
    ["order > page", "order > sleep", "sleep > nothing", "nothing:true > tell"],
  );
  const refuse = () => {
    throw new PermanentError("Not found");
  };
  const runId = await t.start(w, orders(2));
  t.work(refuse);
  await t.settled([runId]);
  expect(await t.step(runId, "page")).toMatchObject({ status: "failed" });
  await t.stopWorkers();

  t.work(refuse);
  await t.wakeNow(runId);
  await t.ended(runId);
  expect((await t.run(runId)).status).toBe("failed");
});

test("the time that a run waits does not count as time it works", async () => {
  const w = await followUp();
  const runId = await t.start(w, orders(1));
  t.work();
  await t.settled([runId]);
  expect((await t.run(runId)).activeMs).toBeLessThan(5_000);
});

/** Sends an offer that a person has approved, and tells about one that was not. */
const offer = async (days = 7) => {
  const workspaceId = await t.workspace();
  const w = await publishReal(
    t.db(),
    workspaceId,
    [
      format("draft", "Offer @<order.body.number>@"),
      [
        "check",
        "approval",
        { question: "Send this offer?", text: "@<draft.text>@", days },
      ],
      send("offer", { text: "@<check.text>@" }),
      send("refused", { text: "@<check.text>@", why: "@<check.answer>@" }),
    ],
    [
      "order > draft",
      "draft > check",
      "check:approved > offer",
      "check:rejected > refused",
    ],
  );
  return { ...w, days };
};

/** Starts the workflow and waits until it asks. */
async function asked(w: Awaited<ReturnType<typeof offer>>, count = 1) {
  const { days: _, ...workflow } = w;
  const runId = await t.start(workflow, orders(count));
  await t.settled([runId]);
  expect((await t.run(runId)).status).toBe("waiting");
  const { id } = await t.db().approval.findFirstOrThrow({ where: { runId } });
  return { runId, scope: { workspaceId: w.workspaceId, approvalId: id } };
}

test("goes on with the texts as the person changed them", async () => {
  const { sent, answer } = outside();
  t.work(answer);
  const { runId, scope } = await asked(await offer(), 2);
  const question = await readApproval(t.db(), scope);
  expect(question).toMatchObject({
    state: "open",
    runId,
    workflowName: "Bills",
    stepName: "Step_check",
    question: {
      title: "Send this offer?",
      texts: [{ text: "Offer 1" }, { text: "Offer 2" }],
    },
  });
  const days = ((question?.expiresAt.getTime() ?? 0) - Date.now()) / DAY;
  expect(days).toBeGreaterThan(6.99);
  expect(days).toBeLessThanOrEqual(7);

  expect(
    await answerApproval(t.db(), scope, {
      answer: "approved",
      texts: ["Offer 1, with a discount", "Offer 2"],
    }),
  ).toBe("answered");
  await t.settled([runId]);
  expect((await t.run(runId)).status).toBe("succeeded");
  expect(sent).toEqual(["offer | Offer 1, with a discount", "offer | Offer 2"]);

  // It shows what was approved, and a second answer changes nothing.
  expect(await readApproval(t.db(), scope)).toMatchObject({
    state: "approved",
    question: {
      texts: [{ text: "Offer 1, with a discount" }, { text: "Offer 2" }],
    },
  });
  expect(await answerApproval(t.db(), scope, { answer: "rejected" })).toBe(
    "too-late",
  );
});

test("shows every question when one answer counts for several", async () => {
  t.work(outside().answer);
  const w = await publishReal(
    t.db(),
    await t.workspace(),
    [
      [
        "check",
        "approval",
        { question: "Send @<order.body.number>@?", text: "Offer" },
      ],
    ],
    ["order > check"],
  );
  const { scope } = await asked({ ...w, days: 7 }, 3);
  expect((await readApproval(t.db(), scope))?.question).toMatchObject({
    title: "3 questions with one answer, the first: Send 1?",
    texts: [{ title: "Send 1?" }, { title: "Send 2?" }, { title: "Send 3?" }],
  });
});

test("takes the other way after a no, or when nobody answers", async () => {
  const { sent, answer } = outside();
  t.work(answer);
  const w = await offer();
  const no = await asked(w);
  await answerApproval(t.db(), no.scope, { answer: "rejected" });
  await t.settled([no.runId]);
  const silence = await asked(w);
  await t.wakeNow(silence.runId);
  await t.ended(silence.runId);
  expect(sent).toEqual([
    "refused | Offer 1 | rejected",
    "refused | Offer 1 | expired",
  ]);
  expect(await readApproval(t.db(), silence.scope)).toMatchObject({
    state: "expired",
  });
  expect(
    await answerApproval(t.db(), silence.scope, {
      answer: "approved",
      texts: ["Offer 1"],
    }),
  ).toBe("too-late");
});

test("of two answers at the same moment, one is too late", async () => {
  const { sent, answer } = outside();
  t.work(answer);
  const w = await offer();
  for (let round = 0; round < 8; round += 1) {
    sent.length = 0;
    const { runId, scope } = await asked(w);
    const [yes, no] = await Promise.all([
      answerApproval(t.db(), scope, { answer: "approved", texts: ["Yes"] }),
      answerApproval(t.db(), scope, { answer: "rejected" }),
    ]);
    expect([yes, no].sort()).toEqual(["answered", "too-late"]);
    await t.settled([runId]);
    expect(sent).toEqual([
      yes === "answered" ? "offer | Yes" : "refused | Offer 1 | rejected",
    ]);
  }
});

test("an answer at the moment it expires counts fully or not at all", async () => {
  const { sent, answer } = outside();
  t.work(answer, { settings: { lookEveryMs: 5 } });
  const w = await offer();
  const results = new Set<string | null>();
  for (let round = 0; round < 30; round += 1) {
    sent.length = 0;
    const { runId, scope } = await asked(w);
    const soon = new Date(Date.now() + 30);
    await t.db().$transaction([
      t.db().run.update({ where: { id: runId }, data: { wakeAt: soon } }),
      t.db().approval.updateMany({
        where: { runId },
        data: { expiresAt: soon },
      }),
    ]);
    await pause(Math.max(0, soon.getTime() - Date.now() - 8 + (round % 16)));
    const result = await answerApproval(t.db(), scope, {
      answer: "approved",
      texts: ["Yes"],
    });
    results.add(result);
    await t.ended(runId);
    const { answer: saved } = await t
      .db()
      .approval.findUniqueOrThrow({ where: { id: scope.approvalId } });
    expect(saved).toBe(result === "answered" ? "approved" : "expired");
    expect(sent).toEqual([
      result === "answered" ? "offer | Yes" : "refused | Offer 1 | expired",
    ]);
  }
  // Otherwise the test did not reach what it is about.
  expect([...results].sort()).toEqual(["answered", "too-late"]);
});

test("a stopped run does not wake up, and its question cannot be answered", async () => {
  const { sent, answer } = outside();
  t.work(answer);
  const { runId, scope } = await asked(await offer());
  const sleeping = await t.start(await followUp(), orders(1));
  await t.settled([sleeping]);

  for (const { id, workspaceId } of [
    { id: runId, workspaceId: scope.workspaceId },
    await t.run(sleeping),
  ]) {
    expect(await stopRun(t.db(), { workspaceId, runId: id })).toBe("stopped");
    await t.wakeNow(id);
  }
  expect(await readApproval(t.db(), scope)).toMatchObject({ state: "stopped" });
  expect(await answerApproval(t.db(), scope, { answer: "rejected" })).toBe(
    "too-late",
  );
  await pause(400);
  expect((await t.run(runId)).status).toBe("stopped");
  expect((await t.run(sleeping)).status).toBe("stopped");
  expect(sent).toEqual([]);
});

test("nobody outside the workspace sees or answers a question", async () => {
  t.work();
  const { runId, scope } = await asked(await offer());
  const stranger = { ...scope, workspaceId: await t.workspace() };
  expect(await readApproval(t.db(), stranger)).toBeNull();
  expect(
    await answerApproval(t.db(), stranger, {
      answer: "approved",
      texts: ["Mine"],
    }),
  ).toBeNull();
  expect(await readApproval(t.db(), { ...scope, approvalId: "x" })).toBeNull();
  expect((await t.run(runId)).status).toBe("waiting");
});

test("what is over during a pause goes on after the workflow is resumed", async () => {
  const { sent, answer } = outside();
  t.work(answer);
  const w = await offer();
  const answered = await asked(w);
  const open = await asked(w);
  const late = await asked(w);
  const { workspaceId, workflowId } = w;
  await pauseWorkflow(t.db(), { workspaceId, workflowId });

  await answerApproval(t.db(), answered.scope, {
    answer: "approved",
    texts: ["Yes"],
  });
  await t.wakeNow(late.runId);
  // Nobody can answer it any more, also before a worker has looked at it.
  expect(await answerApproval(t.db(), late.scope, { answer: "rejected" })).toBe(
    "too-late",
  );
  expect(await readApproval(t.db(), late.scope)).toMatchObject({
    state: "expired",
  });
  await pause(400);
  expect((await t.run(answered.runId)).status).toBe("queued");
  expect((await t.run(late.runId)).status).toBe("waiting");
  expect(sent).toEqual([]);

  const plan = await planResume(t.db(), { workspaceId, workflowId });
  expect(plan).toMatchObject({ held: 3, overdue: 2, needAnswer: 1 });
  await resumeWorkflow(
    t.db(),
    { workspaceId, workflowId },
    {
      seen: plan?.seen ?? "",
      able: "continue",
      unable: "finish",
      busy: "wait",
    },
  );
  await until(async () => sent.length === 2);
  expect(sent.sort()).toEqual(["offer | Yes", "refused | Offer 1 | expired"]);
  expect((await t.run(open.runId)).status).toBe("waiting");
});

test("a wait that ends during a pause goes on after the workflow is resumed", async () => {
  const { sent, answer } = outside();
  t.work(answer);
  const w = await followUp();
  const runId = await t.start(w, orders(1));
  await t.settled([runId]);
  await pauseWorkflow(t.db(), w);
  await t.wakeNow(runId);
  await pause(400);
  expect((await t.run(runId)).status).toBe("waiting");

  const plan = await planResume(t.db(), w);
  expect(plan).toMatchObject({ held: 1, overdue: 1, needAnswer: 0 });
  await resumeWorkflow(t.db(), w, {
    seen: plan?.seen ?? "",
    able: "continue",
    unable: "finish",
    busy: "wait",
  });
  await t.ended(runId);
  expect(sent).toHaveLength(1);
});

test("a step after an approval is tried again without asking again", async () => {
  let calls = 0;
  t.work(() => {
    calls += 1;
    if (calls === 1) throw new BusyError("Later", 3_600_000);
    return undefined;
  });
  const { runId, scope } = await asked(await offer());
  await answerApproval(t.db(), scope, { answer: "approved", texts: ["Yes"] });
  await until(async () => calls === 1);
  await t.stopWorkers();
  t.work(() => {
    calls += 1;
    return undefined;
  });
  await t.wakeNow(runId);
  await t.ended(runId);
  expect((await t.run(runId)).status).toBe("succeeded");
  expect(calls).toBe(2);
  expect(await t.db().approval.count({ where: { runId } })).toBe(1);

  // Starting it again asks once more.
  const again = await runAgain(t.db(), {
    workspaceId: scope.workspaceId,
    runId,
    nodes,
  });
  if (again?.result !== "started") throw new Error("It can run again");
  await t.settled([again.runId]);
  expect(await t.run(again.runId)).toMatchObject({
    status: "waiting",
    repeatOf: runId,
  });
});
