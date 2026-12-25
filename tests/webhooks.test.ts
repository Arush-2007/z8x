import { createHmac } from "node:crypto";
import {
  connectDatabase,
  discardKeptEvents,
  triggerStore,
  WORK_CHANNEL,
} from "@z8x/adapters/postgres";
import { limits } from "@z8x/core/limits";
import {
  receiveWebhook,
  webhookSecret,
  webhookSetup,
} from "@z8x/core/triggers";
import { nodes } from "@z8x/nodes";
import pg from "pg";
import { beforeAll, expect, onTestFinished, test, vi } from "vitest";
import { POST } from "../apps/web/app/webhooks/[token]/route";
import { FakeForm, type Server } from "./apps-script";
import { testDatabase } from "./database";
import { testServer } from "./server";
import {
  makeWorkspace,
  publish,
  runsOf,
  type Scope,
  testNodes,
} from "./trigger-setup";

const database = testDatabase();
const secretKey = "a1".repeat(32);
let databaseUrl: string;

beforeAll(async () => {
  const [row] = await database().$queryRaw<{ name: string }[]>`
    SELECT current_database() AS name`;
  const url = new URL(testServer());
  url.pathname = row?.name ?? "";
  databaseUrl = url.href;
  // The route reads these the first time it is called.
  vi.stubEnv("DATABASE_URL", databaseUrl);
  vi.stubEnv("WEBHOOK_SECRET_KEY", secretKey);
});

const answer = (responseId: string, more = {}) =>
  JSON.stringify({
    formId: "form-1",
    formTitle: "Test drive",
    responseId,
    timestamp: "2027-01-01T09:00:00Z",
    respondentEmail: "",
    responses: { Name: "Asha" },
    ...more,
  });

const sign = (body: string, secret: string) =>
  `sha256=${createHmac("sha256", secret).update(body, "utf8").digest("hex")}`;

function send(token: string, body: string, signature?: string) {
  return POST(
    new Request(`https://hooks.example.com/webhooks/${token}`, {
      method: "POST",
      body,
      headers: signature ? { "X-Z8x-Signature": signature } : {},
    }),
  );
}

async function makeForm(data = {}) {
  const workspaceId = await makeWorkspace(database(), data);
  const scope = await publish(
    database(),
    { workspaceId },
    { form: { type: "google-form" } },
  );
  return withToken(scope);
}

async function withToken<S extends Scope>(scope: S, startNode = "form") {
  const { webhookToken: token } = await database().trigger.findFirstOrThrow({
    where: { workflowId: scope.workflowId, startNode },
  });
  const secret = await webhookSecret(secretKey, token);
  const signed = (body: string) => send(token, body, sign(body, secret));
  return { ...scope, token, secret, signed };
}

test("a signed webhook saves a run, counts it and wakes the run loop", async () => {
  const listener = new pg.Client({ connectionString: databaseUrl });
  await listener.connect();
  onTestFinished(() => listener.end());
  const woken = vi.fn();
  listener.on("notification", woken);
  await listener.query(`LISTEN ${WORK_CHANNEL}`);

  const form = await makeForm();
  expect((await form.signed(answer("a"))).status).toBe(200);

  expect(await runsOf(database(), form)).toMatchObject([
    {
      workspaceId: form.workspaceId,
      workflowVersionId: form.versionId,
      startNode: "form",
      status: "queued",
      depth: 0,
      triggerData: [{ responseId: "a", responses: { Name: "Asha" } }],
    },
  ]);
  const [usage] = await database().usage.findMany({
    where: { workspaceId: form.workspaceId },
  });
  expect(usage?.runs).toBe(1);
  await vi.waitFor(() => expect(woken).toHaveBeenCalledTimes(1));
});

test("the same answer sent many times at once starts one run", async () => {
  const form = await makeForm();
  const sent = await Promise.all(
    Array.from({ length: 8 }, () => form.signed(answer("same"))),
  );
  expect(sent.map(({ status }) => status)).toEqual(Array(8).fill(200));
  expect(await runsOf(database(), form)).toHaveLength(1);
  const [usage] = await database().usage.findMany({
    where: { workspaceId: form.workspaceId },
  });
  expect(usage?.runs).toBe(1);
});

test("two triggers of one workflow may report the same key", async () => {
  const workspaceId = await makeWorkspace(database());
  const scope = await publish(
    database(),
    { workspaceId },
    { first: { type: "google-form" }, second: { type: "google-form" } },
  );
  for (const step of ["first", "second"]) {
    const form = await withToken(scope, step);
    expect((await form.signed(answer("same"))).status).toBe(200);
  }
  expect(await runsOf(database(), scope)).toHaveLength(2);
});

test("a wrong secret, a changed body and no signature get 401 and save nothing", async () => {
  const form = await makeForm();
  const other = await makeForm();
  const body = answer("a");

  const refused = await Promise.all([
    send(form.token, body, sign(body, "wrong")),
    // The right secret, but of another webhook.
    send(form.token, body, sign(body, other.secret)),
    send(form.token, answer("b"), sign(body, form.secret)),
    send(form.token, body),
  ]);
  expect(refused.map(({ status }) => status)).toEqual([401, 401, 401, 401]);

  expect(await runsOf(database(), form)).toEqual([]);
  const trigger = await database().trigger.findFirstOrThrow({
    where: { webhookToken: form.token },
  });
  expect(trigger.webhookCount).toBe(0);
});

test("only an unknown address gets 404, also one of another kind of trigger", async () => {
  const workspaceId = await makeWorkspace(database());
  const scope = await publish(
    database(),
    { workspaceId },
    { daily: { type: "test-schedule", settings: { cron: "0 9 * * *" } } },
  );
  const { token } = await withToken(scope, "daily");
  expect((await send("unknown", "{}")).status).toBe(404);
  expect((await send(token, "{}")).status).toBe(404);
});

test("a workflow that a person paused answers 200 and starts nothing", async () => {
  // A person's pause wins over a plan that has ended.
  const paused = await makeForm({ paidUntil: new Date(Date.now() - 1000) });
  const pause = (pausedAt: Date | null) =>
    database().workflow.update({
      where: { id: paused.workflowId },
      data: { pausedAt, pauseReason: pausedAt && "person" },
    });
  await pause(new Date());
  const paid = await makeForm({ paidUntil: new Date(Date.now() + 60_000) });

  for (const form of [paused, paid]) {
    expect((await form.signed(answer("a"))).status).toBe(200);
  }
  expect(await runsOf(database(), paused)).toEqual([]);
  expect(await runsOf(database(), paid)).toMatchObject([{ status: "queued" }]);

  await pause(null);
  await paused.signed(answer("b"));
  expect(await runsOf(database(), paused)).toHaveLength(1);
});

test("a burst over the limit is told to try later, and nothing more is saved", async () => {
  const form = await makeForm();
  const most = limits.webhooksPerMinutePerAddress;
  // Keeps the test inside one minute.
  await database().trigger.updateMany({
    where: { webhookToken: form.token },
    data: { webhookMinute: new Date(Date.now() + 5 * 60_000) },
  });
  const sent = await Promise.all(
    Array.from({ length: most + 10 }, (_, n) => form.signed(answer(`${n}`))),
  );
  const refused = sent.filter(({ status }) => status === 429);
  expect(refused).toHaveLength(10);
  expect(refused[0]?.headers.get("Retry-After")).toBe("60");
  expect(await runsOf(database(), form)).toHaveLength(most);

  // The next minute starts again.
  await database().trigger.updateMany({
    where: { webhookToken: form.token },
    data: { webhookMinute: new Date(Date.now() - 60_000) },
  });
  expect((await form.signed(answer("later"))).status).toBe(200);
});

test("runs over the plan's month are kept, even when they come together", async () => {
  const form = await makeForm({ plan: "basic" });
  await form.signed(answer("first"));
  await database().usage.updateMany({
    where: { workspaceId: form.workspaceId },
    data: { runs: limits.runsPerMonth.basic - 2 },
  });
  const sent = await Promise.all(
    ["a", "b", "c", "d", "e"].map((id) => form.signed(answer(id))),
  );
  expect(sent.map(({ status }) => status)).toEqual(Array(5).fill(200));
  const runs = await runsOf(database(), form);
  const count = (wanted: string | null) =>
    runs.filter(({ keptBecause }) => keptBecause === wanted).length;
  expect([count(null), count("limit")]).toEqual([1 + 2, 3]);
  const [usage] = await database().usage.findMany({
    where: { workspaceId: form.workspaceId },
  });
  expect(usage?.runs).toBe(limits.runsPerMonth.basic);
});

test("a body that is too large or not an answer is refused", async () => {
  const form = await makeForm();
  const large = answer("a", { formTitle: "x".repeat(1_000_000) });
  expect((await form.signed(large)).status).toBe(413);

  // Without a size in the headers it is still not read to its end.
  let sent = 0;
  const endless = new ReadableStream({
    pull(controller) {
      sent += 100_000;
      controller.enqueue(new Uint8Array(100_000));
    },
  });
  const request = new Request(`https://x.example/webhooks/${form.token}`, {
    method: "POST",
    body: endless,
    duplex: "half",
  } as RequestInit);
  expect((await POST(request)).status).toBe(413);
  expect(sent).toBeLessThan(2_000_000);

  for (const body of ["not json", "null", "[]", "{}"]) {
    expect((await form.signed(body)).status).toBe(400);
  }
  expect(await runsOf(database(), form)).toEqual([]);
});

test("text that Postgres cannot store does not lose the answer", async () => {
  const form = await makeForm();
  const body = answer("odd", { responses: { "Na\0me": "As\0ha \ud83c!" } });
  expect((await form.signed(body)).status).toBe(200);
  expect(await runsOf(database(), form)).toMatchObject([
    { triggerData: [{ responses: { Name: "Asha \ufffd!" } }] },
  ]);
});

test("the sender hears “try again” while the database cannot be reached", async () => {
  const gone = connectDatabase("postgresql://nobody@127.0.0.1:1/none");
  onTestFinished(() => gone.$disconnect());
  vi.spyOn(console, "error").mockImplementationOnce(() => {});
  const result = await receiveWebhook(
    {
      method: "POST",
      path: "/webhooks/any",
      headers: {},
      query: {},
      body: new Uint8Array(),
    },
    { triggers: triggerStore(gone), nodes, secretKey },
  );
  expect(result).toMatchObject({ status: 503, retryAfterSeconds: 60 });
});

// ---------------------------------------------------- The Google Form script

/** The script that the customer copies, and a server that uses the real route. */
async function connectForm(isUp: (now: number) => boolean = () => true) {
  const form = await makeForm();
  const node = testNodes().find("google-form", 1);
  if (!node) throw new Error("No such node");
  const { address, text } = await webhookSetup(node, form.token, {
    addresses: {
      direct: "https://hooks.example.com",
      inbox: "https://inbox.example.com",
    },
    secretKey,
  });
  // Google Forms try again, so they are sent straight to us.
  expect(address).toBe(`https://hooks.example.com/webhooks/${form.token}`);

  const server: Server = async (request, now) => {
    if (!isUp(now)) return null;
    const response = await POST(
      new Request(request.url, {
        method: request.method,
        headers: { ...request.headers, "Content-Type": request.contentType },
        body: request.payload,
      }),
    );
    return { status: response.status, text: await response.text() };
  };
  const google = new FakeForm(text ?? "", server);
  await google.run("setup");
  return { form, google };
}

test("the script sends an answer that the real route accepts", async () => {
  const { form, google } = await connectForm();
  await google.submit(
    "one",
    { " पूरा नाम ": "José 🎉", Cars: ["Swift", "Baleno"] },
    "asha@example.com",
  );
  expect(google.emails).toEqual([]);
  expect(await runsOf(database(), form)).toMatchObject([
    {
      triggerData: [
        {
          responseId: "one",
          respondentEmail: "asha@example.com",
          responses: { "पूरा नाम": "José 🎉", Cars: ["Swift", "Baleno"] },
        },
      ],
    },
  ]);
});

test("answers that arrive while the workflow is stopped are kept once", async () => {
  const { form, google } = await connectForm();
  await database().workflow.update({
    where: { id: form.workflowId },
    data: { pausedAt: new Date(), pauseReason: "failures" },
  });
  await google.submit("one", { Name: "Asha" });
  // The script sends an answer again if ours was lost on the way.
  await form.signed(answer("one"));
  await form.signed(answer("two"));
  expect(google.waiting()).toBe(0);
  expect(google.emails).toEqual([]);
  expect(await runsOf(database(), form)).toMatchObject([
    {
      status: "kept",
      keptBecause: "failures",
      triggerData: [{ responseId: "one", responses: { Name: "Asha" } }],
    },
    { status: "kept", triggerData: [{ responseId: "two" }] },
  ]);
  const { workspaceId } = form;
  expect(await database().usage.count({ where: { workspaceId } })).toBe(0);
});

test("with the server down for two hours, every answer arrives and starts one run", async () => {
  let up = true;
  const { form, google } = await connectForm(() => up);
  up = false;
  for (let n = 0; n < 5; n++) await google.submit(`answer-${n}`, { N: `${n}` });
  await google.passHours(2);
  expect(google.waiting()).toBe(5);
  expect(await runsOf(database(), form)).toEqual([]);

  up = true;
  await google.passHours(2);
  const runs = await runsOf(database(), form);
  expect(
    runs.map((run) => (run.triggerData as { responseId: string }[])[0]),
  ).toMatchObject([0, 1, 2, 3, 4].map((n) => ({ responseId: `answer-${n}` })));
  expect(google.waiting()).toBe(0);
  expect(google.emails).toEqual([]);
});

/** Stops the workflow, and keeps as many events for it as there is room for. */
async function fillUp({ workspaceId, workflowId }: Scope, startNode: string) {
  const { activeVersionId } = await database().workflow.update({
    where: { id: workflowId },
    data: { pausedAt: new Date(), pauseReason: "failures" },
  });
  await database().run.createMany({
    data: Array.from({ length: limits.keptEventsPerWorkflow }, () => ({
      workspaceId,
      workflowId,
      workflowVersionId: activeVersionId ?? "",
      startNode,
      triggerData: [],
      status: "kept" as const,
      keptBecause: "failures",
    })),
  });
}

test("an answer for which there is no room stays with the form until there is", async () => {
  const { form, google } = await connectForm();
  const { workspaceId, workflowId } = form;
  await fillUp(form, "form");
  await google.submit("one", { Name: "Asha" });
  expect(google.waiting()).toBe(1);
  expect(await form.signed(answer("one"))).toMatchObject({ status: 503 });

  await discardKeptEvents(database(), { workspaceId, workflowId });
  await google.passHours(1);
  expect(google.waiting()).toBe(0);
  expect(google.emails).toEqual([]);
  expect(
    await database().run.findMany({ where: { workflowId, status: "kept" } }),
  ).toMatchObject([{ triggerData: [{ responseId: "one" }] }]);
});

test("a sender that does not try again hears no error when there is no room", async () => {
  const scope = await publish(
    database(),
    { workspaceId: await makeWorkspace(database()) },
    { hook: { type: "webhook-trigger" } },
    { nodes },
  );
  const { token } = await withToken(scope, "hook");
  await fillUp(scope, "hook");
  expect(await send(token, "{}")).toMatchObject({ status: 200 });
});
