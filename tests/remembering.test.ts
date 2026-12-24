import { runAgain } from "@z8x/adapters/postgres";
import { postgresMemory, savedKey } from "@z8x/adapters/postgres/memory";
import type { JsonObject } from "@z8x/core/contracts";
import { limits } from "@z8x/core/limits";
import { BusyError, PermanentError } from "@z8x/core/node-format";
import { nodes } from "@z8x/nodes";
import { expect, test } from "vitest";
import { until } from "./engine/setup";
import { publishReal, type Step } from "./real-workflow";
import { outside, realTest } from "./waiting-setup";

const t = realTest();

const remember: Step = ["new", "remember", { key: "@<order.body.id>@" }];
const tell: Step = [
  "tell",
  "http-request",
  { method: "POST", url: "https://tell.test", body: { id: "@<new.key>@" } },
];
/** Tells about each order that is new. */
const telling = async (workspaceId: string, isPrivate = false) =>
  publishReal(
    t.db(),
    workspaceId,
    [remember, tell],
    ["order > new", "new > tell"],
    { isPrivate },
  );
const withIds = (...ids: unknown[]) =>
  ids.map((id): JsonObject => ({ body: { id: id as string } }));

async function run(
  w: Awaited<ReturnType<typeof telling>>,
  ...ids: unknown[]
): Promise<string> {
  const id = await t.start(w, withIds(...ids));
  await t.ended(id);
  return id;
}

test("a second run skips what the first one passed on", async () => {
  const { sent, answer } = outside();
  t.work(answer);
  const workspaceId = await t.workspace();
  const w = await telling(workspaceId);
  const long = "x".repeat(3_000);
  await run(w, "a", "b", "a", long);
  expect(sent.splice(0)).toEqual(["tell | a", "tell | b", `tell | ${long}`]);
  const second = await run(w, "b", "c", long);
  expect(sent.splice(0)).toEqual(["tell | c"]);
  expect((await t.run(second)).status).toBe("succeeded");

  // Everything was seen, so the path ends without a word.
  await run(w, "a", "c");
  expect(sent).toEqual([]);

  // Another workflow remembers for itself.
  await run(await telling(workspaceId), "a");
  expect(sent).toEqual(["tell | a"]);

  const failed = await run(w, " ", "d");
  expect(await t.step(failed, "new")).toMatchObject({
    error: { message: expect.stringContaining("1 of 2 items failed") },
  });
});

test("a run that goes on after its worker died does not skip its own items", async () => {
  const { sent, answer } = outside();
  const w = await telling(await t.workspace());
  t.work(() => {
    throw new BusyError("Later", 3_600_000);
  });
  const runId = await t.start(w, withIds("a", "b"));
  await until(
    async () =>
      (await t.db().rememberedItem.count({
        where: { workflowId: w.workflowId },
      })) === 2 && (await t.run(runId)).status === "queued",
  );
  await t.stopWorkers();
  t.work(answer);
  await t.wakeNow(runId);
  await t.ended(runId);
  expect(sent.sort()).toEqual(["tell | a", "tell | b"]);
});

test("a test run skips what is remembered, and adds nothing", async () => {
  const { sent, answer } = outside();
  t.work(answer);
  const workspaceId = await t.workspace();
  const live = await telling(workspaceId);
  await run(live, "a");
  const draft = await t.db().workflowVersion.findUniqueOrThrow({
    where: { id: live.workflowVersionId },
  });
  const { id: workflowVersionId } = await t.db().workflowVersion.create({
    data: {
      workspaceId,
      workflowId: live.workflowId,
      number: 2,
      document: draft.document as object,
      isPrivate: true,
    },
  });
  sent.length = 0;
  await run({ ...live, workflowVersionId }, "a", "b");
  await run({ ...live, workflowVersionId }, "b");
  expect(sent.splice(0)).toEqual(["tell | b", "tell | b"]);
  await run(live, "b");
  expect(sent).toEqual(["tell | b"]);
});

test("running a failed run again passes on what that run saw, and no more", async () => {
  const { sent, answer } = outside();
  let isDown = true;
  t.work((request) => {
    if (isDown) throw new PermanentError("The app is down");
    return answer(request);
  });
  const workspaceId = await t.workspace();
  const w = await telling(workspaceId);
  const failed = await run(w, "a", "b");
  expect((await t.run(failed)).status).toBe("failed");

  isDown = false;
  await run(w, "a", "c");
  expect(sent.splice(0)).toEqual(["tell | c"]);

  const again = async (runId: string) => {
    const started = await runAgain(t.db(), { workspaceId, runId, nodes });
    if (started?.result !== "started") throw new Error("It can run again");
    await t.ended(started.runId);
    return started.runId;
  };
  const second = await again(failed);
  expect(sent.splice(0)).toEqual(["tell | a", "tell | b"]);
  // A person asks for it once more, whichever of the two they start from.
  await again(second);
  await again(failed);
  expect(sent.splice(0)).toHaveLength(4);
  // Any other run still skips them.
  await run(w, "a", "b");
  expect(sent).toEqual([]);
});

test("one dead page never pauses a workflow that has nothing new, and only dead ones do", async () => {
  const dead = new Set(["gone.test"]);
  t.work(({ url }) => {
    if (dead.has(new URL(url).hostname)) throw new PermanentError("Not found");
    return undefined;
  });
  const page: Step = [
    "page",
    "http-request",
    { method: "GET", url: "https://@<order.body.id>@" },
  ];
  const w = await publishReal(
    t.db(),
    await t.workspace(),
    [page, remember, tell],
    ["order > page", "page > new", "new > tell"],
  );
  const isPaused = async () =>
    (await t.db().workflow.findUniqueOrThrow({ where: { id: w.workflowId } }))
      .pausedAt !== null;
  const { failuresInARowBeforePause: most } = limits;
  for (let n = 0; n <= most; n++) {
    const id = await run(w, "works.test", "gone.test");
    expect((await t.run(id)).status).toBe("done_with_errors");
  }
  expect(await isPaused()).toBe(false);

  dead.add("works.test");
  for (let n = 1; n <= most; n++) {
    expect(await isPaused()).toBe(false);
    await run(w, "works.test", "gone.test");
  }
  expect(await isPaused()).toBe(true);
});

test("runs of one split skip what another one of them has seen", async () => {
  const { sent, answer } = outside();
  t.work(answer);
  const workspaceId = await t.workspace();
  const w = await publishReal(
    t.db(),
    workspaceId,
    [["split", "split-into-runs"], remember, tell],
    ["order > split", "split > new", "new > tell"],
  );
  const ended = async (runId: string) => {
    await t.ended(runId);
    const parts = await t.db().run.findMany({ where: { parentRunId: runId } });
    for (const { id } of parts) await t.ended(id);
  };
  const first = await run(w, "a", "a", "b");
  await ended(first);
  expect(sent.splice(0)).toEqual(["tell | a", "tell | b"]);

  // Again, the first “a” passes and the second one is a repeat.
  const again = await runAgain(t.db(), { workspaceId, runId: first, nodes });
  if (again?.result !== "started") throw new Error("It can run again");
  await ended(again.runId);
  expect(sent).toEqual(["tell | a", "tell | b"]);
});

test("a workspace never reads what another one remembers", async () => {
  t.work();
  const w = await telling(await t.workspace());
  const runId = await run(w, "a");
  const memory = postgresMemory(t.db());
  const scope = { ...w, stepId: "new", runId: crypto.randomUUID() };
  expect(await memory.seen(scope, ["a", "b"])).toEqual(new Set(["a"]));
  expect(
    await memory.seen({ ...scope, workspaceId: await t.workspace() }, ["a"]),
  ).toEqual(new Set());
  expect(await memory.seen({ ...scope, runId }, ["a"])).toEqual(new Set());
});

test("a key that Postgres refuses is saved without what it refuses", () => {
  expect(savedKey("a\0b\ud83d")).toBe("ab\ufffd");
  expect(savedKey("x".repeat(501))).toMatch(/^sha256:[0-9a-f]{64}$/);
});
