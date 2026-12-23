import { createServer } from "node:http";
import type { AddressInfo } from "node:net";
import { createHttpClient } from "@z8x/adapters/http";
import type { HttpRequest, HttpResponse, Json } from "@z8x/core/contracts";
import { limits } from "@z8x/core/limits";
import { nodes } from "@z8x/nodes";
import { beforeAll, expect, onTestFinished, test } from "vitest";
import { type Answer, engineTest, until } from "./engine/setup";
import { orders, publishReal, type Step } from "./real-workflow";

const t = engineTest();
beforeAll(t.findUrl);

interface Asked {
  kind: string;
  steps: Step[];
  count: number;
}

const KEY = "s3cret-key-of-a-customer";

/** Puts a run of a workflow for some orders in the queue. */
async function queue({ kind, steps, count }: Asked) {
  const workspaceId = await t.workspace();
  const { id: connectionId } = await t.database().connection.create({
    data: {
      workspaceId,
      app: "ai",
      name: "Mine",
      ...(await t
        .adapters()
        .keys.seal(workspaceId, JSON.stringify({ kind, key: KEY }))),
    },
  });
  const all: Step[] = steps.map(([id, type, settings]) =>
    type === "ai" ? [id, type, settings, connectionId] : [id, type, settings],
  );
  const { startNode, ...ids } = await publishReal(
    t.database(),
    workspaceId,
    all,
    steps.map(([id], at) => `${steps[at - 1]?.[0] ?? "order"} > ${id}`),
  );
  const { id: runId } = await t.database().run.create({
    data: { ...ids, startNode, triggerData: orders(count) },
  });
  return { workspaceId, connectionId, runId };
}

function startWorker(adapters = t.adapters()) {
  const worker = t.worker({ adapters, nodes });
  onTestFinished(async () => {
    worker.stop();
    await worker.finished;
  });
  return worker;
}

/** Runs it to the end, with a stand-in for the AI. */
async function runWith(asked: Asked, answer: Answer) {
  const ids = await queue(asked);
  startWorker(t.adapters(answer));
  await t.settled([ids.runId]);
  return { ...ids, run: await t.run(ids.runId) };
}

const saying = (text: string) => ({
  body: { stop_reason: "end_turn", content: [{ type: "text", text }] },
});

const promptIn = ({ body }: HttpRequest) =>
  (body as { messages: { content: string }[] }).messages[0]?.content ?? "";

test("an answer reaches the next step, and only a failed one is asked again", async () => {
  const asked: string[] = [];
  const answer = (request: HttpRequest): Partial<HttpResponse> => {
    const prompt = promptIn(request);
    asked.push(prompt);
    const isFirst = asked.filter((each) => each === prompt).length === 1;
    return prompt === "Thank 2" && isFirst
      ? { status: 529, body: { error: { message: "Overloaded" } } }
      : saying(`${prompt}!`);
  };
  const { run, runId, workspaceId } = await runWith(
    {
      kind: "anthropic",
      count: 3,
      steps: [
        ["ai", "ai", { prompt: "Thank @<order.body.number>@" }],
        ["text", "format-text", { text: "@<ai.text>@", change: "upper" }],
      ],
    },
    answer,
  );
  expect(run.status).toBe("succeeded");
  expect(asked.sort()).toEqual(["Thank 1", "Thank 2", "Thank 2", "Thank 3"]);

  const steps = await t.steps(runId);
  const texts = steps.find(({ nodeId }) => nodeId === "text")?.output as {
    items: { text: string }[];
  };
  expect(texts.items.map(({ text }) => text).sort()).toEqual([
    "THANK 1!",
    "THANK 2!",
    "THANK 3!",
  ]);
  expect(JSON.stringify(steps)).not.toContain(KEY);
  // The customer pays for it, so it must not use up a credit of ours.
  const usage = await t.database().usage.findMany({ where: { workspaceId } });
  expect(usage.every(({ costUsd }) => Number(costUsd) === 0)).toBe(true);
});

test("a wrong key pauses the run, so that nothing is lost", async () => {
  const { run, connectionId } = await runWith(
    { kind: "gemini", count: 1, steps: [["ai", "ai", { prompt: "Hi" }]] },
    () => ({
      status: 400,
      body: {
        error: {
          message: "API key not valid. Please pass a valid API key.",
          details: [{ reason: "API_KEY_INVALID" }],
        },
      },
    }),
  );
  expect(run.status).toBe("paused");
  const { refusedAt } = await t
    .database()
    .connection.findUniqueOrThrow({ where: { id: connectionId } });
  expect(refusedAt).not.toBeNull();
});

const thanks: Step[] = [
  ["ai", "ai", { prompt: "Thank @<order.body.number>@" }],
];

test("a worker that stops in a long list loses no answer that was paid for", async () => {
  const count = 23;
  const { runId } = await queue({ kind: "anthropic", count, steps: thanks });
  const asked: string[] = [];
  let release = () => {};
  const isReleased = new Promise<void>((resolve) => {
    release = resolve;
  });
  const slow = startWorker(
    t.adapters(async (request) => {
      asked.push(promptIn(request));
      // The third group hangs.
      if (asked.length > 2 * limits.aiAnswersAtOncePerStep) await isReleased;
      return saying("Hi");
    }),
  );
  await until(() => asked.length === 3 * limits.aiAnswersAtOncePerStep);
  // Whoever comes after a crash finds this.
  const kept = (await t.steps(runId)).filter(
    ({ nodeId, status }) => nodeId === "ai" && status === "succeeded",
  );
  expect(kept).toHaveLength(2 * limits.aiAnswersAtOncePerStep);

  slow.stop();
  release();
  await slow.finished;
  expect(asked).toHaveLength(3 * limits.aiAnswersAtOncePerStep);

  startWorker(
    t.adapters((request) => {
      asked.push(promptIn(request));
      return saying("Hi");
    }),
  );
  await t.settled([runId]);
  expect((await t.run(runId)).status).toBe("succeeded");
  expect(asked).toHaveLength(count);
  expect(new Set(asked).size).toBe(count);
});

/** The web client of the programs, sent to a server of the test. */
async function realClient(status: number, body: Json) {
  const server = createServer((_, response) => {
    response.writeHead(status, { "content-type": "application/json" });
    response.end(JSON.stringify(body));
  });
  await new Promise<void>((done) => server.listen(0, "127.0.0.1", done));
  onTestFinished(() => void server.close());
  const url = `http://127.0.0.1:${(server.address() as AddressInfo).port}/`;
  const client = createHttpClient({
    allowedAddresses: ["127.0.0.1"],
    log() {},
  });
  const adapters = t.adapters();
  adapters.http = {
    send: (request, connection) => client.send({ ...request, url }, connection),
  };
  return adapters;
}

test.each([
  ["gemini", 403, "paused"],
  ["openai", 403, "failed"],
  ["anthropic", 500, "queued"],
])(
  "a key that %s repeats with %i is saved nowhere",
  async (kind, status, end) => {
    const message = `Consumer 'api_key:${KEY}' has been suspended.`;
    const ids = await queue({ kind, count: 1, steps: thanks });
    startWorker(await realClient(status, { error: { message } }));
    const isTried = async () =>
      (await t.steps(ids.runId)).some(
        ({ nodeId, error }) => nodeId === "ai" && error,
      );
    await until(isTried);
    if (end !== "queued") {
      await t.settled([ids.runId]);
      expect((await t.run(ids.runId)).status).toBe(end);
    }
    const saved = [await t.steps(ids.runId), await t.run(ids.runId)];
    expect(JSON.stringify(saved)).not.toContain(KEY);
  },
);
