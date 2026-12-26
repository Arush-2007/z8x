import { randomUUID } from "node:crypto";
import { keepingEmailSender } from "@z8x/adapters/local";
import {
  emailStore,
  type RunStatus,
  saveAccountEmail,
} from "@z8x/adapters/postgres";
import { resendEmailSender } from "@z8x/adapters/resend";
import type { EmailSender, EmailStore } from "@z8x/core/contracts";
import { newsEmail, startEmailLoop } from "@z8x/core/emails";
import { limits } from "@z8x/core/limits";
import { PermanentError, TemporaryError } from "@z8x/core/node-format";
import {
  beforeAll,
  beforeEach,
  expect,
  onTestFinished,
  test,
  vi,
} from "vitest";
import type { Prisma } from "../packages/adapters/postgres/generated/client";
import { databaseWithClock } from "./clock";
import { engineTest, until } from "./engine/setup";
import { addPastRuns } from "./past-runs";
import {
  lookNow,
  makeConnection,
  publish,
  sheetNode,
  startLoop,
  testNodes,
} from "./trigger-setup";

const t = engineTest();
beforeAll(t.findUrl);
const appUrl = "https://app.example.com";
const store = () => emailStore(t.database());
const lookForNews = () => store().saveNews((news) => newsEmail(news, appUrl));

beforeEach(async () => {
  await t.database().workspace.deleteMany();
  await t.database().user.deleteMany();
  await t.database().email.deleteMany();
});

const minutesAgo = (minutes: number) => new Date(Date.now() - minutes * 60_000);
const emails = () =>
  t.database().email.findMany({ orderBy: [{ createdAt: "asc" }] });
const subjects = async () => (await emails()).map(({ subject }) => subject);

/** Lets the time pass that must lie between two emails about the same thing. */
const waitAnHour = () =>
  t.database().$executeRaw`UPDATE emails SET created_at = created_at
    - ${limits.minutesBetweenEmails + 1}::int * interval '1 minute'`;

/** A workspace with one person in it, whose address is confirmed. */
async function makeOwner(
  name = "asha",
  workspace: Prisma.WorkspaceUpdateInput = {},
  { emailVerified = true, failureEmails = true } = {},
) {
  const workspaceId = await t.workspace();
  await t.database().workspace.update({
    where: { id: workspaceId },
    data: workspace,
  });
  await t.database().user.create({
    data: {
      id: name,
      name,
      email: `${name}@example.com`,
      emailVerified,
      members: { create: { workspaceId, failureEmails } },
    },
  });
  return workspaceId;
}

/** A workflow whose runs have ended in some way. */
async function makeWorkflow(
  workspaceId: string,
  name = "Unpaid bills",
  options: { isPrivate?: boolean } = {},
) {
  const workflow = await t.workflow(
    workspaceId,
    [["send", "ask", { n: 1 }]],
    ["begin > send"],
    options,
  );
  await t.database().workflow.update({
    where: { id: workflow.workflowId },
    data: { name },
  });
  const end = async (
    status: RunStatus,
    error?: string,
    run: Partial<Prisma.RunUncheckedCreateInput> = {},
  ) => {
    const { id } = await t.database().run.create({
      data: {
        ...workflow,
        startNode: "begin",
        triggerData: [],
        status,
        finishedAt: status === "paused" ? null : new Date(),
        ...run,
      },
    });
    if (error) {
      await t.database().runStep.create({
        data: {
          workspaceId,
          runId: id,
          nodeId: "send",
          itemIndex: -1,
          status: status === "paused" ? "waiting" : "failed",
          error: { kind: "permanent", message: error },
        },
      });
    }
    return id;
  };
  return { ...workflow, end };
}

// ------------------------------------------------------------ What is told

test("a run that failed is told once, with a link to the step", async () => {
  const workflow = await makeWorkflow(await makeOwner());
  const runId = await workflow.end("failed", "No answer from the bank");
  await workflow.end("succeeded");
  await workflow.end("stopped");
  await lookForNews();
  await lookForNews();
  expect(await emails()).toMatchObject([
    {
      workspaceId: workflow.workspaceId,
      toAddress: "asha@example.com",
      subject: "“Unpaid bills”: 1 run failed",
      text: expect.stringContaining(`${appUrl}/executions/${runId}#step-send`),
    },
  ]);
});

test("in the next hour nothing is sent, and then everything since is counted", async () => {
  const workflow = await makeWorkflow(await makeOwner());
  await workflow.end("failed", "The first");
  await lookForNews();
  await workflow.end("failed", "The second", { finishedAt: minutesAgo(5) });
  await workflow.end("done_with_errors", "The third");
  await workflow.end("paused", "The fourth", {
    startedAt: minutesAgo(10),
  });
  await lookForNews();
  expect(await subjects()).toHaveLength(1);

  await waitAnHour();
  await lookForNews();
  const [, second] = await emails();
  expect(second?.subject).toBe(
    "“Unpaid bills”: 1 run failed, 1 run finished with errors, 1 run waits for you",
  );
  expect(second?.text).toContain("The third");
  await waitAnHour();
  await lookForNews();
  expect(await subjects()).toHaveLength(2);
});

test("each workflow has its own hour, and each workspace hears only of its own", async () => {
  const mine = await makeOwner("asha");
  const other = await makeOwner("ravi");
  await (await makeWorkflow(mine, "One")).end("failed", "a");
  await (await makeWorkflow(mine, "Two")).end("failed", "b");
  await (await makeWorkflow(other, "Three")).end("failed", "c");
  await lookForNews();
  const sent = (await emails()).map(({ toAddress, subject }) => [
    toAddress,
    subject.slice(0, 7),
  ]);
  expect(sent.sort()).toEqual([
    ["asha@example.com", "“One”: "],
    ["asha@example.com", "“Two”: "],
    ["ravi@example.com", "“Three”"],
  ]);
});

test("a workflow that was paused after many failures is one email", async () => {
  const workflow = await makeWorkflow(await makeOwner());
  for (let at = 0; at < limits.failuresInARowBeforePause; at += 1) {
    await workflow.end("failed", "Wrong key");
  }
  const pause = (pauseReason: string) =>
    t.database().workflow.update({
      where: { id: workflow.workflowId },
      data: { pausedAt: new Date(), pauseReason },
    });
  await pause("failures");
  await lookForNews();
  const [email] = await emails();
  expect(email?.subject).toBe("“Unpaid bills” is paused");
  expect(email?.text).toContain("10 runs failed");

  // Whoever pauses it themselves knows.
  await waitAnHour();
  await pause("person");
  await lookForNews();
  expect(await subjects()).toHaveLength(1);
  await pause("failures");
  await lookForNews();
  expect(await subjects()).toHaveLength(2);
});

test("tests of a draft, the switch and an address that is not confirmed send nothing", async () => {
  const workflow = await makeWorkflow(await makeOwner("asha"), "A test", {
    isPrivate: true,
  });
  await workflow.end("failed", "Only a test");
  for (const [name, options] of [
    ["ravi", { failureEmails: false }],
    ["emil", { emailVerified: false }],
  ] as const) {
    const silent = await makeWorkflow(await makeOwner(name, {}, options));
    await silent.end("failed", "Told to nobody");
  }
  await lookForNews();
  expect(await subjects()).toEqual([]);
});

test("a watched resource is told when it stays unreadable, and again after it worked", async () => {
  const workspaceId = await makeOwner();
  const connectionId = await makeConnection(t.database(), workspaceId);
  const scope = await publish(
    t.database(),
    { workspaceId },
    {
      watch: {
        type: "test-sheet",
        connectionId,
        settings: { sheet: "bills", tab: "A" },
      },
    },
  );
  const fail = (failures: number, kind = "temporary") =>
    t.database().check.updateMany({
      where: { workspaceId },
      data: { failures, error: { kind, message: "The sheet is gone" } },
    });
  await fail(limits.failedLooksBeforeEmail - 1);
  await lookForNews();
  expect(await subjects()).toEqual([]);
  await fail(limits.failedLooksBeforeEmail);
  await lookForNews();
  await waitAnHour();
  await fail(limits.failedLooksBeforeEmail + 5);
  await lookForNews();
  const [email, ...more] = await emails();
  expect(more).toEqual([]);
  expect(email?.subject).toBe("“Test” cannot see new changes");
  expect(email?.text).toContain("The sheet is gone");
  expect(email?.text).toContain(`/workflows/${scope.workflowId}`);

  // It worked in between. An expired sign-in does not pass, so it is told soon.
  await t.database().check.updateMany({ data: { toldAt: null } });
  await fail(1, "sign-in-expired");
  await lookForNews();
  expect(await subjects()).toHaveLength(2);
});

test("a problem of a look that works and a look that fails are each told once", async () => {
  const workspaceId = await makeOwner();
  const connectionId = await makeConnection(t.database(), workspaceId);
  const settings = { sheet: "bills", tab: "A" };
  await publish(
    t.database(),
    { workspaceId },
    { watch: { type: "test-sheet", connectionId, settings } },
  );
  let problem: string | undefined;
  let failure: Error | undefined;
  const node = sheetNode(
    () => {
      if (failure) throw failure;
      return {};
    },
    () => problem,
  );
  startLoop(t.database(), testNodes(node));
  /** Looks some times, an hour apart, and gives the emails about it. */
  const newEmails = async (looks = 1) => {
    const found: string[] = [];
    for (let n = 0; n < looks; n++) {
      await lookNow(t.database(), "test-sheet:bills");
      await lookForNews();
      found.push(...(await subjects()));
      await t.database().email.deleteMany();
    }
    return found;
  };
  const told = "Something that “Test” watches needs correcting";
  const failed = "“Test” cannot see new changes";
  expect(await newEmails()).toEqual([]);
  problem = "The tab “March” no longer exists.";
  expect(await newEmails(2)).toEqual([told]);

  // One failed look is no news, and does not make the problem new.
  failure = new TemporaryError("Google is busy");
  expect(await newEmails()).toEqual([]);
  failure = undefined;
  expect(await newEmails()).toEqual([]);

  failure = new PermanentError("The spreadsheet is gone");
  expect(await newEmails(2)).toEqual([failed]);
  failure = undefined;
  expect(await newEmails()).toEqual([]);
  problem = undefined;
  expect(await newEmails()).toEqual([]);

  // A problem that begins while the looks fail is told after them.
  failure = new PermanentError("The spreadsheet is gone");
  expect(await newEmails()).toEqual([failed]);
  failure = undefined;
  problem = "The tab “April” no longer exists.";
  expect(await newEmails()).toEqual([told]);
}, 60_000);

test("workflows that started each other too often are told", async () => {
  const workspaceId = await makeOwner();
  const connectionId = await makeConnection(t.database(), workspaceId);
  const settings = { sheet: "bills", tab: "A" };
  await publish(
    t.database(),
    { workspaceId },
    { watch: { type: "test-sheet", connectionId, settings } },
  );
  const stop = () =>
    t.database().trigger.updateMany({ data: { loopStoppedAt: new Date() } });
  await stop();
  await lookForNews();
  await stop();
  await lookForNews();
  expect(await subjects()).toEqual(["“Test” was stopped from starting itself"]);
});

test("the runs of a month are told at 80% and at 100%, once each", async () => {
  const workspaceId = await makeOwner("asha", {}, { failureEmails: false });
  const all = limits.runsPerMonth.basic;
  const now = new Date();
  const month = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), 1));
  const use = (runs: number) =>
    t.database().usage.upsert({
      where: { workspaceId_month: { workspaceId, month } },
      create: { workspaceId, month, runs },
      update: { runs },
    });
  for (const share of [0.79, 0.8, 0.9, 1, 1.1]) {
    await use(Math.floor(all * share));
    await lookForNews();
    await lookForNews();
    await waitAnHour();
  }
  expect(await subjects()).toEqual([
    "80% of this month's runs are used",
    `All ${all.toLocaleString("en-US")} runs of this month are used`,
  ]);
});

test("the end of a plan is told before and after, and again for the next one", async () => {
  const days = (count: number) => minutesAgo(-count * 24 * 60);
  const workspaceId = await makeOwner("asha", { paidUntil: days(10) });
  const paidUntil = async (date: Date) => {
    await t.database().workspace.update({
      where: { id: workspaceId },
      data: { paidUntil: date },
    });
    await lookForNews();
    await lookForNews();
    return subjects();
  };
  const soon = "Your plan ends soon";
  const over = "Your plan has ended, and your workflows have stopped";
  expect(await paidUntil(days(4))).toEqual([]);
  expect(await paidUntil(days(2))).toEqual([soon]);
  expect(await paidUntil(minutesAgo(1))).toEqual([soon, over]);
  expect(await paidUntil(days(30))).toHaveLength(2);
  expect(await paidUntil(days(1))).toEqual([soon, over, soon]);
});

test("the month before is told from the 25th at nine, once and only if it had runs", async () => {
  const { database, setClock } = await databaseWithClock(
    t.database(),
    t.databaseUrl(),
  );
  const store = emailStore(database);
  const lookAt = async (time: string) => {
    await setClock(new Date(time));
    await store.saveNews((news) => newsEmail(news, appUrl));
    await store.saveNews((news) => newsEmail(news, appUrl));
    return (await emails()).map(({ toAddress, subject }) => [
      toAddress.split("@")[0],
      subject.match(/spreadsheets of (\w+)/)?.[1],
    ]);
  };
  const add = (workspaceId: string, workflowId: string, ends: string[]) =>
    addPastRuns(
      t.database(),
      { workspaceId, workflowId },
      ends.map((at) => ({ at, activeMs: 0 })),
    );
  const asha = await makeOwner("asha", {}, { failureEmails: false });
  const [bills, leads] = [await makeWorkflow(asha), await makeWorkflow(asha)];
  // The last minute of October and the first one of December do not count.
  await add(asha, bills.workflowId, [
    ...["2026-10-31T18:29:00Z", "2026-10-31T18:30:00Z", "2026-11-05T10:00:00Z"],
    "2026-11-30T18:30:00Z",
  ]);
  await add(asha, leads.workflowId, ["2026-11-30T18:29:00Z"]);
  const john = await makeOwner("john", { timeZone: "America/New_York" });
  const johns = await makeWorkflow(john);
  await add(john, johns.workflowId, ["2026-12-01T04:30:00Z"]);
  await makeOwner("quiet");

  expect(await lookAt("2026-12-25T03:29:00Z")).toEqual([]);
  expect(await lookAt("2026-12-25T03:30:00Z")).toEqual([["asha", "November"]]);
  expect(await lookAt("2026-12-25T13:59:00Z")).toHaveLength(1);
  expect(await lookAt("2026-12-25T14:00:00Z")).toEqual([
    ["asha", "November"],
    ["john", "November"],
  ]);
  expect(await lookAt("2027-01-24T12:00:00Z")).toHaveLength(2);
  expect(await lookAt("2027-01-25T12:00:00Z")).toHaveLength(3);
  const [first] = await emails();
  expect(first?.text).toContain("2 workflows had 3 runs in November 2026.");
  expect(first?.text).toContain("On 1 January 2027, we delete");
  expect(first?.text).toContain(
    "https://app.example.com/workflows/spreadsheets?month=2026-11",
  );
});

test("a run that waited is told again when it fails later", async () => {
  const { end: _, ...workflow } = await makeWorkflow(await makeOwner());
  const [id = ""] = await t.start(workflow);
  // It waited for a person, who was told, and then it went on.
  await t.database().run.update({
    where: { id },
    data: { toldAt: minutesAgo(120) },
  });
  const worker = t.worker({
    answer: () => {
      throw new PermanentError("Refused");
    },
  });
  await t.settled([id]);
  worker.stop();
  await worker.finished;
  expect(await t.run(id)).toMatchObject({ status: "failed", toldAt: null });
  await lookForNews();
  expect(await subjects()).toEqual(["“Unpaid bills”: 1 run failed"]);
});

test("two workers that look at the same moment save one email", async () => {
  const workflow = await makeWorkflow(await makeOwner());
  await workflow.end("failed", "Once");
  await Promise.all(Array.from({ length: 6 }, lookForNews));
  expect(await subjects()).toHaveLength(1);
});

test("a crash while the email is written loses nothing", async () => {
  const workflow = await makeWorkflow(await makeOwner());
  await workflow.end("failed", "Once");
  const crash = store().saveNews(() => {
    throw new Error("The worker was killed");
  });
  await expect(crash).rejects.toThrow("killed");
  await lookForNews();
  expect(await subjects()).toHaveLength(1);
});

// ------------------------------------------------------------------ Sending

const every = { send: 20, news: 20, removeOld: 60_000 };
const start = (emailSender: EmailSender, changed: Partial<EmailStore> = {}) => {
  const loop = startEmailLoop({
    emails: { ...store(), ...changed },
    emailSender,
    appUrl,
    every,
  });
  const stop = async () => {
    loop.stop();
    await loop.finished;
  };
  onTestFinished(stop);
  return stop;
};
const saveOne = (to = "asha@example.com") =>
  saveAccountEmail(t.database(), {
    to,
    subject: "Confirm",
    text: `https://app.example.com/${randomUUID()}`,
    html: "<p>Confirm</p>",
    sendBefore: minutesAgo(-60),
  });
const quiet = () => {
  const errors = vi.spyOn(console, "error").mockImplementation(() => {});
  onTestFinished(() => errors.mockRestore());
  return errors;
};
const allSent = () =>
  until(
    async () =>
      (await t.database().email.count({ where: { sentAt: null } })) === 0,
  );

test("several workers send each email once, and forget its words", async () => {
  const sender = keepingEmailSender();
  const send = vi.spyOn(sender, "send");
  const people = Array.from({ length: 30 }, (_, at) => `p${at}@example.com`);
  for (const to of people) await saveOne(to);
  start(sender);
  start(sender);
  start(sender);
  await allSent();
  expect(send).toHaveBeenCalledTimes(people.length);
  expect(sender.kept.map(({ to }) => to).sort()).toEqual(people.sort());
  for (const email of await emails()) {
    expect(email).toMatchObject({ text: null, html: null, nextTryAt: null });
  }
});

test("a worker that dies after sending makes the next one use the same id", async () => {
  const errors = quiet();
  const sender = keepingEmailSender();
  const send = vi.spyOn(sender, "send");
  await saveOne();
  const kill = start(sender, {
    emailSent: async () => {
      throw new Error("The worker was killed");
    },
  });
  await until(() => sender.kept.length === 1);
  await until(() => errors.mock.calls.length > 0);
  await kill();
  // The claim of the dead worker has run out.
  await t.database().email.updateMany({ data: { nextTryAt: new Date() } });
  start(sender);
  await allSent();
  expect(send).toHaveBeenCalledTimes(2);
  // The service sees the same id, and delivers one.
  expect(sender.kept).toHaveLength(1);
});

test("a service that is down is tried again, and nothing personal is logged", async () => {
  const errors = quiet();
  const sender = keepingEmailSender();
  let tries = 0;
  await saveOne();
  start({
    async send(email) {
      tries += 1;
      if (tries === 1) throw new TemporaryError("Resend answered 500");
      await sender.send(email);
    },
  });
  await until(async () => (await emails())[0]?.error !== null);
  const [waiting] = await emails();
  expect(waiting).toMatchObject({ error: "Resend answered 500", sentAt: null });
  expect(waiting?.nextTryAt?.getTime()).toBeGreaterThan(Date.now());
  await t.database().email.updateMany({ data: { nextTryAt: new Date() } });
  await allSent();
  expect(sender.kept).toHaveLength(1);
  expect((await emails())[0]?.error).toBeNull();
  expect(JSON.stringify(errors.mock.calls)).not.toContain("asha@example.com");
});

test("a lost connection to the service loses no email", async () => {
  quiet();
  await saveOne();
  const delivered: unknown[] = [];
  let tries = 0;
  // What `fetch` throws when the service cannot be reached.
  vi.stubGlobal("fetch", async (_url: string, { body }: { body: string }) => {
    tries += 1;
    if (tries === 1) throw new TypeError("fetch failed");
    delivered.push(JSON.parse(body));
    return Response.json({ id: "1" });
  });
  onTestFinished(() => {
    vi.unstubAllGlobals();
  });
  start(resendEmailSender({ apiKey: "key", from: "hello@example.com" }));
  await until(async () => (await emails())[0]?.error === "fetch failed");
  const [waiting] = await emails();
  expect(waiting?.text).toContain("https://");
  expect(waiting?.nextTryAt?.getTime()).toBeGreaterThan(Date.now());
  await t.database().email.updateMany({ data: { nextTryAt: new Date() } });
  await allSent();
  expect(delivered).toMatchObject([{ to: ["asha@example.com"] }]);
});

test("an address that cannot exist is given up, with the reason", async () => {
  quiet();
  await saveOne();
  start({
    send: async () => {
      throw new PermanentError("Resend answered 422: Invalid `to`");
    },
  });
  await until(async () => (await emails())[0]?.nextTryAt === null);
  expect(await emails()).toMatchObject([
    { sentAt: null, error: expect.stringContaining("422"), text: null },
  ]);
});

test("an email is never tried again once the service may have forgotten it", async () => {
  await saveOne();
  await t.database().email.updateMany({
    data: { sendBefore: null },
  });
  const [claimed] = await store().claimEmails({ atMost: 5, claimForMs: 1 });
  expect(claimed).toMatchObject({ to: "asha@example.com", tries: 1 });
  const [saved] = await emails();
  const hours = ((saved?.sendBefore?.getTime() ?? 0) - Date.now()) / 3_600_000;
  expect(hours).toBeGreaterThan(19);
  expect(hours).toBeLessThan(24);

  await t.database().email.updateMany({
    data: { sendBefore: minutesAgo(1), nextTryAt: minutesAgo(1) },
  });
  expect(await store().claimEmails({ atMost: 5, claimForMs: 1 })).toEqual([]);
  await store().removeOld();
  expect(await emails()).toMatchObject([
    { nextTryAt: null, text: null, error: "It could not be sent in time" },
  ]);
  await t.database().email.updateMany({
    data: { createdAt: minutesAgo(61 * 24 * 60) },
  });
  await store().removeOld();
  expect(await emails()).toEqual([]);
});

// ------------------------------------------------------------- Questions

test("every question is told once, also in a quiet hour and without failure emails", async () => {
  const workspaceId = await makeOwner("asha", {}, { failureEmails: false });
  const { end } = await makeWorkflow(workspaceId, "Offers");
  const ask = async (
    status: RunStatus,
    { end: endOne = end, title = "Send it?", days = 7 } = {},
  ) => {
    const runId = await endOne(status, undefined, {
      finishedAt: status === "waiting" ? null : new Date(),
    });
    const { id } = await t.database().approval.create({
      data: {
        workspaceId,
        runId,
        nodeId: "send",
        content: { title, texts: [{ key: "a", text: "Dear Asha" }] },
        expiresAt: new Date(Date.now() + days * 86_400_000),
      },
    });
    return id;
  };
  const first = await ask("waiting");
  await Promise.all([lookForNews(), lookForNews()]);
  await lookForNews();
  const [email] = await emails();
  expect(email).toMatchObject({
    subject: "“Offers” asks: Send it?",
    toAddress: "asha@example.com",
  });
  expect(email?.text).toContain(`${appUrl}/approvals/${first}`);

  // Those that nobody can answer any more, and a person's own test, need none.
  await ask("stopped");
  await ask("waiting", { days: -1 });
  const draft = await makeWorkflow(workspaceId, "Draft", { isPrivate: true });
  await ask("waiting", { end: draft.end });
  await lookForNews();
  expect(await subjects()).toHaveLength(1);

  await ask("waiting", { title: "And this?" });
  await ask("waiting", { title: "Or that?" });
  await lookForNews();
  const [, both] = await emails();
  expect(both?.subject).toBe("“Offers” asks you 2 questions");
  expect(both?.text).toContain("And this?");
  expect(both?.text).toContain("Or that?");
  expect(await emails()).toHaveLength(2);
});
