import type { HttpRequest, HttpResponse } from "@z8x/core/contracts";
import { nodes } from "@z8x/nodes";
import { beforeAll, expect, onTestFinished, test } from "vitest";
import { type Answer, engineTest } from "./engine/setup";
import { orders, publishReal, type Step } from "./real-workflow";

const t = engineTest();
beforeAll(t.findUrl);

/** Runs a workflow for some orders, with a stand-in for the AI. */
async function runWith(
  { kind, steps, count }: { kind: string; steps: Step[]; count: number },
  answer: Answer,
) {
  const workspaceId = await t.workspace();
  const adapters = t.adapters(answer);
  const { id: connectionId } = await t.database().connection.create({
    data: {
      workspaceId,
      app: "ai",
      name: "Mine",
      ...(await adapters.keys.seal(
        workspaceId,
        JSON.stringify({ kind, key: "s3cret" }),
      )),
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
  const worker = t.worker({ adapters, nodes });
  onTestFinished(async () => {
    worker.stop();
    await worker.finished;
  });
  await t.settled([runId]);
  return { workspaceId, connectionId, runId, run: await t.run(runId) };
}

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
      : {
          body: {
            stop_reason: "end_turn",
            content: [{ type: "text", text: `${prompt}!` }],
          },
        };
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
  expect(JSON.stringify(steps)).not.toContain("s3cret");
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
