import { spawn } from "node:child_process";
import {
  listPayments,
  type Payment,
  publishDraft,
  readPlanUse,
  runAgain,
  savePayment,
  startKeptEvents,
  startTestRun,
  triggerStore,
} from "@z8x/adapters/postgres";
import {
  findWorkspaces,
  nextPeriod,
  setPlan,
  workflowsBeyondPlan,
} from "@z8x/adapters/postgres/owner";
import { type WorkflowDraft, workflowDraft } from "@z8x/core/contracts";
import { limits } from "@z8x/core/limits";
import { nodes } from "@z8x/nodes";
import { expect, test } from "vitest";
import { makeConnection } from "./trigger-setup";
import { outside, realTest } from "./waiting-setup";

const t = realTest();
const db = () => t.db();

const DAY_MS = 86_400_000;
const inDays = (days: number) => new Date(Date.now() + days * DAY_MS);
/** Close enough: the database and this program each read the clock. */
const about = (date: Date) =>
  expect.toSatisfy(
    (found: Date) => Math.abs(found.getTime() - date.getTime()) < 10_000,
  );

const workspace = async (
  data: { plan?: string; paidUntil?: Date | null; name?: string } = {},
) => (await db().workspace.create({ data: { name: "Test", ...data } })).id;
const stateOf = (workspaceId: string) =>
  db().workspace.findUniqueOrThrow({
    where: { id: workspaceId },
    select: { plan: true, paidUntil: true },
  });

/** A payment by hand for the month that begins now. */
const payment = (workspaceId: string, changes: Partial<Payment> = {}) => ({
  workspaceId,
  source: "by-hand" as const,
  sourceId: crypto.randomUUID(),
  plan: "basic" as const,
  amountPaise: 200_000,
  paidAt: new Date(),
  startsAt: new Date(),
  endsAt: inDays(30),
  ...changes,
});

const step = (
  id: string,
  type: string,
  settings = {},
  connectionId: string | null = null,
) => ({ id, type, name: id, settings, version: 1, connectionId });
const draftOf = (...steps: ReturnType<typeof step>[]): WorkflowDraft =>
  workflowDraft.parse({
    inputs: [],
    steps,
    lines: steps
      .slice(1)
      .map(({ id }, at) => ({ from: steps[at]?.id, to: id })),
  });

/** Starts by hand, and sends something. */
const sending = () =>
  draftOf(
    step("begin", "manual-trigger"),
    step("send", "http-request", {
      method: "POST",
      url: "https://outside.test",
      body: { text: "sent" },
    }),
  );

async function makeWorkflow(workspaceId: string, draft: WorkflowDraft) {
  const { id: workflowId } = await db().workflow.create({
    data: { workspaceId, name: "Bills", draft },
  });
  return { workspaceId, workflowId };
}
const publish = (scope: { workspaceId: string; workflowId: string }) =>
  publishDraft(db(), scope, { revision: 0, nodes });
const tryOut = (scope: { workspaceId: string; workflowId: string }) =>
  startTestRun(db(), scope, { revision: 0, nodes });

async function makeForm(workspaceId: string) {
  const scope = await makeWorkflow(
    workspaceId,
    draftOf(step("hook", "webhook-trigger")),
  );
  await publish(scope);
  const { id } = await db().trigger.findFirstOrThrow({
    where: { workflowId: scope.workflowId },
  });
  let events = 0;
  return {
    ...scope,
    /** An event arrives. Returns what became of it. */
    async event() {
      events += 1;
      await triggerStore(db()).startFromWebhook(
        { id, workspaceId },
        {
          triggerId: id,
          items: [{}],
          duplicateKey: `event ${events}`,
          depth: 0,
        },
      );
      const run = await db().run.findFirst({
        where: {
          workflowId: scope.workflowId,
          duplicateKey: `event ${events}`,
        },
      });
      return run?.keptBecause ?? run?.status;
    },
  };
}

// ------------------------------------------------------------------- Trial

test("when the trial ends, everything waits until a payment starts it again", async () => {
  const { sent, answer } = outside();
  const workspaceId = await workspace({ plan: "trial", paidUntil: inDays(1) });
  const scope = await makeWorkflow(workspaceId, sending());
  await publish(scope);
  const form = await makeForm(workspaceId);
  expect(await form.event()).toBe("queued");
  expect(await tryOut(scope)).toMatchObject({ result: "started" });
  await db().run.deleteMany();

  await db().workspace.update({
    where: { id: workspaceId },
    data: { paidUntil: inDays(-1) },
  });
  expect(await readPlanUse(db(), { workspaceId })).toMatchObject({
    plan: "trial",
    hasEnded: true,
    runs: 1,
    testRuns: 1,
  });
  expect(await tryOut(scope)).toEqual({ result: "plan-ended" });
  expect(await form.event()).toBe("unpaid");
  const version = await db().workflowVersion.findFirstOrThrow({
    where: { workflowId: scope.workflowId, isPrivate: false },
  });
  const held = await t.start(
    { ...scope, workflowVersionId: version.id, startNode: "begin" },
    [{}],
  );

  // It looks so rarely that only the payment can wake it in time.
  t.work(answer, { settings: { lookEveryMs: 60_000 } });
  await new Promise((resolve) => setTimeout(resolve, 500));
  expect((await t.run(held)).status).toBe("queued");

  expect(await savePayment(db(), payment(workspaceId))).toBe(true);
  await t.ended(held);
  expect((await t.run(held)).status).toBe("succeeded");
  expect(sent).toEqual(["outside | sent"]);
  // An event waits for a person all the same.
  const kept = { workflowId: form.workflowId, status: "kept" as const };
  expect(await db().run.count({ where: kept })).toBe(1);
  expect(await startKeptEvents(db(), form)).toMatchObject({ started: 1 });
  expect(await tryOut(scope)).toMatchObject({ result: "started" });
});

// ---------------------------------------------------------------- Payments

test("a payment gives the plan, and some days more than the paid month", async () => {
  const workspaceId = await workspace({ plan: "trial", paidUntil: inDays(3) });
  const paid = payment(workspaceId, { plan: "ai-own-key" });
  expect(await savePayment(db(), { ...paid, note: "only for me" })).toBe(true);
  expect(await stateOf(workspaceId)).toEqual({
    plan: "ai-own-key",
    paidUntil: new Date(paid.endsAt.getTime() + limits.daysOfGrace * DAY_MS),
  });
  const { workspaceId: _, sourceId: __, ...shown } = paid;
  expect(await listPayments(db(), { workspaceId, atMost: 5 })).toEqual([
    { id: expect.any(String), ...shown },
  ]);
  expect(await readPlanUse(db(), { workspaceId })).toMatchObject({
    hasEnded: false,
    paymentsEndAt: paid.endsAt,
  });
});

test("the same payment counts once, also when it is saved twice at once", async () => {
  const workspaceId = await workspace({ paidUntil: inDays(1) });
  const paid = payment(workspaceId);
  const answers = await Promise.all(
    Array.from({ length: 6 }, () => savePayment(db(), paid)),
  );
  expect(answers.filter(Boolean)).toHaveLength(1);
  const after = await stateOf(workspaceId);
  // Even if it comes back with another month and plan.
  const changed = { ...paid, plan: "ai-included", endsAt: inDays(90) } as const;
  expect(await savePayment(db(), changed)).toBe(false);
  expect(await stateOf(workspaceId)).toEqual(after);
  expect(await db().payment.count({ where: { workspaceId } })).toBe(1);
  // The same number from somewhere else is another payment.
  expect(await savePayment(db(), { ...paid, source: "razorpay" })).toBe(true);
});

test("a payment never moves the end back, and gives no end to a plan without one", async () => {
  const later = inDays(60);
  const workspaceId = await workspace({ paidUntil: later });
  await savePayment(db(), payment(workspaceId, { plan: "ai-own-key" }));
  expect(await stateOf(workspaceId)).toEqual({
    plan: "ai-own-key",
    paidUntil: later,
  });

  const ours = await workspace({ paidUntil: null });
  await savePayment(db(), payment(ours));
  expect((await stateOf(ours)).paidUntil).toBeNull();

  // Two that arrive together both count.
  const busy = await workspace({ paidUntil: inDays(1) });
  await Promise.all(
    [30, 60, 45].map((days) =>
      savePayment(db(), payment(busy, { endsAt: inDays(days) })),
    ),
  );
  expect((await stateOf(busy)).paidUntil).toEqual(
    about(inDays(60 + limits.daysOfGrace)),
  );
});

test("the next payment by hand follows the last one", async () => {
  const next = async (workspaceId: string) => {
    const { startsAt, paidUntil } = await nextPeriod(db(), {
      workspaceId,
      months: 1,
    });
    return { startsAt, paidUntil };
  };
  // It begins at once in the trial.
  const trial = await workspace({ plan: "trial", paidUntil: inDays(10) });
  expect((await next(trial)).startsAt).toEqual(about(new Date()));

  const early = await workspace({ paidUntil: inDays(9) });
  await savePayment(db(), payment(early, { endsAt: inDays(5) }));
  expect((await next(early)).startsAt).toEqual(about(inDays(5)));
  // In the days of grace it still did.
  const late = await workspace({ paidUntil: inDays(1) });
  await savePayment(db(), payment(late, { endsAt: inDays(-3) }));
  expect((await next(late)).startsAt).toEqual(about(inDays(-3)));
  // After them, nobody pays for the days without a plan.
  const gone = await workspace({ paidUntil: inDays(-10) });
  await savePayment(db(), payment(gone, { endsAt: inDays(-10) }));
  expect((await next(gone)).startsAt).toEqual(about(new Date()));

  const ours = await workspace({ paidUntil: null });
  expect((await next(ours)).paidUntil).toBeNull();

  // A month from the last day of January ends on the last one of February.
  const [start, end] = [new Date("2027-01-31T09:00:00Z"), inDays(400)];
  const january = await workspace({ paidUntil: end });
  await savePayment(db(), payment(january, { startsAt: start, endsAt: end }));
  const { startsAt, endsAt } = await nextPeriod(db(), {
    workspaceId: january,
    months: 12,
  });
  expect(startsAt).toEqual(end);
  expect(endsAt.getUTCFullYear()).toBe(end.getUTCFullYear() + 1);
});

test("a smaller plan in the middle of a month has its own limit at once", async () => {
  const workspaceId = await workspace({
    plan: "ai-own-key",
    paidUntil: inDays(20),
  });
  const form = await makeForm(workspaceId);
  expect(await form.event()).toBe("queued");
  await db().usage.updateMany({
    where: { workspaceId },
    data: { runs: limits.runsPerMonth.basic + 500 },
  });
  expect(await form.event()).toBe("queued");

  await savePayment(db(), payment(workspaceId, { plan: "basic" }));
  expect(await form.event()).toBe("limit");
  // The event is not lost. It has room again in the larger plan.
  expect(await startKeptEvents(db(), form)).toMatchObject({
    started: 0,
    left: 1,
  });
  await savePayment(db(), payment(workspaceId, { plan: "ai-own-key" }));
  expect(await startKeptEvents(db(), form)).toMatchObject({ started: 1 });
  expect((await readPlanUse(db(), { workspaceId })).runs).toBe(
    limits.runsPerMonth.basic + 502,
  );
});

test("the month begins again on the first, at midnight in UTC", async () => {
  const workspaceId = await workspace();
  const now = new Date();
  const lastMonth = new Date(
    Date.UTC(now.getUTCFullYear(), now.getUTCMonth() - 1),
  );
  await db().usage.create({
    data: { workspaceId, month: lastMonth, runs: 900, testRuns: 90 },
  });
  expect(await readPlanUse(db(), { workspaceId })).toEqual({
    plan: "basic",
    paidUntil: null,
    hasEnded: false,
    paymentsEndAt: null,
    timeZone: "Asia/Kolkata",
    runs: 0,
    testRuns: 0,
    nextMonth: new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() + 1)),
  });
});

// ---------------------------------------------------------------- AI steps

test("a workflow with the real AI step needs a plan that has it", async () => {
  const workspaceId = await workspace({ plan: "basic" });
  const login = await makeConnection(db(), workspaceId, "ai");
  const draft = draftOf(
    step("begin", "manual-trigger"),
    step("ai", "ai", { prompt: "Say hello" }, login),
  );
  const scope = await makeWorkflow(workspaceId, draft);
  const refused = {
    result: "refused",
    problems: [{ stepId: "ai", kind: "plan" }],
  };
  expect(await publish(scope)).toMatchObject(refused);
  expect(await tryOut(scope)).toMatchObject(refused);
  expect(await db().workflowVersion.count({ where: scope })).toBe(0);

  await setPlan(db(), { workspaceId, plan: "ai-own-key", paidUntil: null });
  expect(await publish(scope)).toEqual({ result: "published", number: 1 });
  expect(await tryOut(scope)).toMatchObject({ result: "started" });

  // Before a smaller plan, the owner's commands name what goes on all the same.
  const beyond = (plan: "basic" | "ai-own-key") =>
    workflowsBeyondPlan(db(), { workspaceId, plan, aiNodes: ["ai"] });
  await makeForm(workspaceId);
  expect(await beyond("basic")).toEqual(["Bills"]);
  expect(await beyond("ai-own-key")).toEqual([]);
});

// -------------------------------------------------------------- Workspaces

test("neither of two workspaces sees or changes the plan of the other", async () => {
  const ours = await workspace({ plan: "trial", paidUntil: inDays(2) });
  const theirs = await workspace({ plan: "trial", paidUntil: inDays(-2) });
  const before = await stateOf(ours);
  await savePayment(db(), payment(theirs, { plan: "ai-own-key" }));
  const form = await makeForm(theirs);
  await form.event();

  expect(await stateOf(ours)).toEqual(before);
  expect(await listPayments(db(), { workspaceId: ours, atMost: 5 })).toEqual(
    [],
  );
  expect(await readPlanUse(db(), { workspaceId: ours })).toMatchObject({
    plan: "trial",
    paymentsEndAt: null,
    runs: 0,
  });
  // A payment that is saved for one is not saved again for the other.
  const [saved] = await db().payment.findMany({
    where: { workspaceId: theirs },
  });
  const again = payment(ours, { plan: "ai-included" });
  expect(
    await savePayment(db(), { ...again, sourceId: saved?.sourceId ?? "" }),
  ).toBe(false);
  expect(await stateOf(ours)).toEqual(before);

  const run = await db().run.findFirstOrThrow({
    where: { workspaceId: theirs },
  });
  expect(await runAgain(db(), { workspaceId: ours, runId: run.id })).toBeNull();
});

// ------------------------------------------------------ The owner's commands

/** Runs one of them as `npm run` does, and types these lines. */
async function command(name: string, ...typed: string[]) {
  const program = spawn(
    process.execPath,
    ["node_modules/tsx/dist/cli.mjs", `scripts/owner/${name}.ts`],
    { env: { ...process.env, DATABASE_URL: t.databaseUrl() } },
  );
  let said = "";
  program.stdout.on("data", (data) => {
    said += data;
  });
  program.stderr.on("data", (data) => {
    said += data;
  });
  program.stdin.end(typed.map((line) => `${line}\n`).join(""));
  const code = await new Promise((resolve) => program.on("close", resolve));
  return { said, code };
}

async function customer(email: string, paidUntil: Date | null) {
  const workspaceId = await workspace({
    name: "Asha's bakery",
    plan: "trial",
    paidUntil,
  });
  await db().user.create({
    data: {
      id: crypto.randomUUID(),
      name: "Asha",
      email,
      members: { create: { workspaceId } },
    },
  });
  return workspaceId;
}

test("the owner enters a payment, and only a yes saves it", async () => {
  const workspaceId = await customer("asha@example.com", inDays(-1));
  const before = await stateOf(workspaceId);
  const typed = ["ASHA@", "1", "basic", "2000", "1", "UPI 77", "With setup"];

  const unsure = await command("payment-add", ...typed, "y");
  expect(unsure.said).toContain("Nothing was changed.");
  expect(unsure.code).toBe(1);
  expect(await stateOf(workspaceId)).toEqual(before);

  const { said, code } = await command("payment-add", ...typed, "yes");
  expect(said).toContain("Payment: ₹2,000 for Basic");
  expect(said).toContain("Now:     Free trial, until");
  expect(said).toContain("with 4 days of grace");
  expect(code).toBe(0);
  const [saved] = await db().payment.findMany({ where: { workspaceId } });
  expect(saved).toMatchObject({
    source: "byHand",
    sourceId: "UPI 77",
    plan: "basic",
    amountPaise: 200_000,
    note: "With setup",
  });
  const after = await stateOf(workspaceId);
  expect(after.plan).toBe("basic");
  expect(after.paidUntil?.getTime()).toBe(
    (saved?.endsAt.getTime() ?? 0) + limits.daysOfGrace * DAY_MS,
  );

  const again = await command("payment-add", ...typed, "yes");
  expect(again.said).toContain("a payment with this number is saved already");
  expect(await stateOf(workspaceId)).toEqual(after);
}, 60_000);

test("the owner asks again for what cannot be read", async () => {
  await customer("ravi@example.com", inDays(3));
  const { said } = await command(
    "payment-add",
    ...["nobody at all", "ravi", "9", "1", "trial", "ai-own-key"],
    ...["2,000", "0", "799.5", "1.5", "2"],
  );
  for (const words of [
    "There is none like that.",
    "Type a number from the list.",
    "Type one of these names.",
    "Type only the number",
    "Type a number from 1 to 24.",
    "Nothing was changed.",
  ]) {
    expect(said).toContain(words);
  }
}, 60_000);

test("the owner sets the end of a plan by hand, or removes it", async () => {
  const workspaceId = await customer("mira@example.com", null);
  const set = (...typed: string[]) =>
    command("plan-set", "mira", "1", ...typed, "yes");
  const { said } = await set("", "2027-02-31", "2027-01-31");
  expect(said).toContain("Now:  Free trial, without an end");
  expect(said).toContain("Type a day as year-month-day");
  // The whole day, on the clock of the workspace.
  expect(await stateOf(workspaceId)).toEqual({
    plan: "trial",
    paidUntil: new Date("2027-01-31T18:30:00Z"),
  });
  await set("ai-included", "never");
  expect(await stateOf(workspaceId)).toEqual({
    plan: "ai-included",
    paidUntil: null,
  });
}, 60_000);

test("the owner finds workspaces by address, name and id", async () => {
  const id = await customer("zoya@example.com", null);
  const find = async (search: string) =>
    (await findWorkspaces(db(), { search, atMost: 50 })).map((one) => one.id);
  for (const search of ["zoya@", "ZOYA@EXAMPLE.COM", id]) {
    expect(await find(search)).toEqual([id]);
  }
  expect(await find("Asha's")).toContain(id);
  expect(await find("%")).toEqual([]);
  // One that nobody belongs to is found too.
  const empty = await workspace({ name: "Left behind" });
  expect(await find("left behind")).toEqual([empty]);
});
