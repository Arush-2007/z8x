import { stopRun } from "@z8x/adapters/postgres";
import type { JsonObject } from "@z8x/core/contracts";
import {
  AnswerTooLargeError,
  BusyError,
  NoAnswerError,
  PermanentError,
  SignInExpiredError,
  TemporaryError,
} from "@z8x/core/node-format";
import { afterEach, beforeAll, expect, test, vi } from "vitest";
import {
  type Answer,
  engineTest,
  numbers,
  pause,
  sentNumber,
  testNodes,
  until,
} from "./setup";

const t = engineTest();
beforeAll(t.findUrl);

let workers: { stop(): void; finished: Promise<void> }[] = [];
const work = (...args: Parameters<typeof t.worker>) => {
  const worker = t.worker(...args);
  workers.push(worker);
  return worker;
};
afterEach(async () => {
  for (const worker of workers) worker.stop();
  await Promise.all(workers.map(({ finished }) => finished));
  workers = [];
  vi.restoreAllMocks();
});

const n = (step: string) => ({ n: `@<${step}.n>@` });

/** Starts a run, waits until it settles, and returns its row and its steps. */
async function runToEnd(
  workflow: Awaited<ReturnType<typeof t.workflow>>,
  items = [{ n: 1 }],
) {
  const [id = ""] = await t.start(workflow, items);
  await t.settled([id]);
  const steps = await t.steps(id);
  return {
    id,
    run: await t.run(id),
    steps,
    whole: (nodeId: string) =>
      steps.find((step) => step.nodeId === nodeId && step.itemIndex === -1),
  };
}

test("runs steps in order, and saves what a later step uses in full", async () => {
  const w = await t.workflow(
    await t.workspace(),
    [
      ["used", "pass", n("begin")],
      ["unused", "pass", n("used")],
      ["send", "ask", n("used")],
      ["total", "sum", n("send")],
    ],
    ["begin > used", "used > unused", "unused > send", "send > total"],
  );
  const sent: number[] = [];
  work({ answer: (request) => void sent.push(sentNumber(request)) });
  const { run, whole, steps } = await runToEnd(w, numbers(25));

  expect(run.status).toBe("succeeded");
  expect(sent.toSorted((a, b) => a - b)).toEqual(numbers(25).map(({ n }) => n));
  expect(whole("used")?.output).toEqual({ kind: "full", items: numbers(25) });
  expect(whole("unused")?.output).toEqual({
    kind: "sample",
    items: numbers(20),
    count: 25,
  });
  expect(whole("unused")?.itemOrigins).toHaveLength(25);
  expect(steps.filter(({ nodeId }) => nodeId === "send")).toHaveLength(26);
  expect(whole("total")?.output).toMatchObject({ items: [{ n: 300 }] });
  expect(run).toMatchObject({ claimedBy: null, inFlight: null });
  expect(run.finishedAt).not.toBeNull();
});

test("a step has the same id in every run, and a copy of it has another", async () => {
  const steps: Parameters<typeof t.workflow>[1] = [
    ["a", "who"],
    ["b", "who"],
  ];
  const lines = ["begin > a", "begin > b"];
  const workspaceId = await t.workspace();
  const w = await t.workflow(workspaceId, steps, lines);
  // As after copying a workflow, which keeps the ids of its steps.
  const copy = await t.workflow(workspaceId, steps, lines);
  work();
  const idsIn = async (workflow: typeof w) => {
    const { whole } = await runToEnd(workflow);
    return ["a", "b"].map((id) => whole(id)?.output);
  };
  const ids = await idsIn(w);
  expect(await idsIn(w)).toEqual(ids);
  const all = [...ids, ...(await idsIn(copy))].map((one) =>
    JSON.stringify(one),
  );
  expect(new Set(all).size).toBe(4);
});

test("a step with several lines runs once, and an empty path is skipped", async () => {
  const w = await t.workflow(
    await t.workspace(),
    [
      ["sort", "sort", n("begin")],
      ["even", "pass", n("sort")],
      ["odd", "pass", n("sort")],
      ["join", "sum", n("sort")],
    ],
    [
      "begin > sort",
      "sort:even > even",
      "sort:odd > odd",
      "even > join",
      "odd > join",
    ],
  );
  work();
  const both = await runToEnd(w, numbers(5));
  expect(both.whole("join")?.output).toMatchObject({ items: [{ n: 10 }] });
  expect(both.whole("sort")?.itemBranches).toEqual([
    "even",
    "odd",
    "even",
    "odd",
    "even",
  ]);

  const onlyEven = await runToEnd(w, [{ n: 2 }, { n: 4 }]);
  expect(onlyEven.whole("odd")?.status).toBe("skipped");
  expect(onlyEven.whole("join")?.output).toMatchObject({ items: [{ n: 6 }] });
  expect(onlyEven.run.status).toBe("succeeded");
});

test("one item that fails for good does not stop the others", async () => {
  const w = await t.workflow(
    await t.workspace(),
    [
      ["send", "ask", n("begin")],
      ["after", "pass", n("send")],
    ],
    ["begin > send", "send > after"],
  );
  const refuse =
    (isBad: (n: number) => boolean): Answer =>
    (request) => {
      if (isBad(sentNumber(request))) throw new PermanentError("No such chat");
      return undefined;
    };
  const first = work({ answer: refuse((n) => n === 3) });
  const some = await runToEnd(w, numbers(12));
  expect(some.run.status).toBe("done_with_errors");
  expect(some.whole("after")?.itemOrigins).toHaveLength(11);
  expect(some.steps.find(({ itemIndex }) => itemIndex === 3)).toMatchObject({
    status: "failed",
    error: { kind: "permanent", message: "No such chat" },
    failedSettings: { n: "3" },
  });
  expect(some.whole("send")).toMatchObject({
    status: "succeeded",
    error: { message: "1 of 12 items failed. The first one: No such chat" },
  });
  first.stop();
  await first.finished;

  work({ answer: refuse(() => true) });
  const all = await runToEnd(w, numbers(2));
  expect(all.run.status).toBe("failed");
  expect(all.whole("after")?.status).toBe("skipped");
});

test("settings that do not fit fail the item with a clear message", async () => {
  const w = await t.workflow(
    await t.workspace(),
    [["pass", "pass", { n: "@<begin.word>@ apples" }]],
    ["begin > pass"],
  );
  work();
  const { run, whole } = await runToEnd(w);
  expect(run.status).toBe("failed");
  expect(whole("pass")).toMatchObject({
    status: "failed",
    failedSettings: { n: " apples" },
  });
  expect(whole("pass")?.error).toMatchObject({
    message: expect.stringContaining("The settings are not right. n:"),
  });
});

test("tries again after a passing failure, and only the items that failed", async () => {
  const w = await t.workflow(
    await t.workspace(),
    [
      ["read", "rows", { count: "3", size: "1" }],
      ["send", "ask", n("read")],
    ],
    ["begin > read", "read > send"],
  );
  const calls: string[] = [];
  work({
    answer: (request) => {
      const name = request.method === "GET" ? "read" : sentNumber(request);
      calls.push(String(name));
      const tries = calls.filter((call) => call === String(name)).length;
      if (name === "read" && tries < 3) throw new NoAnswerError("silence");
      if (name === 1 && tries < 2) throw new TemporaryError("try later");
      if (name === 2 && tries < 3) throw new BusyError("slow down", 30);
      return undefined;
    },
  });
  const { run, whole, steps } = await runToEnd(w);
  expect(run.status).toBe("succeeded");
  expect(calls.toSorted()).toEqual(
    ["read", "read", "read", "0", "1", "1", "2", "2", "2"].toSorted(),
  );
  expect(whole("read")?.attempts).toBe(3);
  expect(steps.find(({ itemIndex }) => itemIndex === 2)?.attempts).toBe(3);
});

test("gives up after the last try", async () => {
  const w = await t.workflow(
    await t.workspace(),
    [["read", "rows", { count: "3", size: "1" }]],
    ["begin > read"],
  );
  let calls = 0;
  work({
    settings: { triesPerStep: 3 },
    answer: () => {
      calls += 1;
      throw new TemporaryError("The app is down");
    },
  });
  const { run, whole } = await runToEnd(w);
  expect(run.status).toBe("failed");
  expect(calls).toBe(3);
  expect(whole("read")).toMatchObject({
    attempts: 3,
    error: { kind: "temporary", message: "The app is down" },
  });
});

test("a long delay frees the worker, and what was done is not done again", async () => {
  const w = await t.workflow(
    await t.workspace(),
    [["send", "ask", n("begin")]],
    ["begin > send"],
  );
  const sent: number[] = [];
  let isBusy = true;
  const options = {
    settings: { longestWaitInPlaceMs: 50 },
    answer: (request: Parameters<Answer>[0]) => {
      const number = sentNumber(request);
      if (number === 4 && isBusy) throw new BusyError("slow down", 400);
      sent.push(number);
      return undefined;
    },
  };
  work(options);
  const [id = ""] = await t.start(w, numbers(6));
  await until(
    async () => (await t.run(id)).claimedBy === null && sent.length > 0,
  );
  const waiting = await t.run(id);
  expect(waiting).toMatchObject({ status: "queued", inFlight: null });
  expect(waiting.wakeAt.getTime()).toBeGreaterThan(Date.now());
  isBusy = false;

  await t.settled([id]);
  expect((await t.run(id)).status).toBe("succeeded");
  expect(sent.toSorted()).toEqual([0, 1, 2, 3, 4, 5]);
});

test("a send without an answer waits for a person, unless repeating is harmless", async () => {
  const workspace = await t.workspace();
  const lines = ["begin > send"];
  const asks = await t.workflow(
    workspace,
    [["send", "ask", n("begin")]],
    lines,
  );
  const resends = await t.workflow(
    workspace,
    [["send", "safe", n("begin")]],
    lines,
  );
  const sent: number[] = [];
  let silences = 0;
  work({
    answer: (request) => {
      sent.push(sentNumber(request));
      if (sentNumber(request) === 11 && silences++ === 0) {
        throw new NoAnswerError("The app did not answer");
      }
      return undefined;
    },
  });

  const paused = await runToEnd(asks, numbers(25));
  expect(paused.run).toMatchObject({ status: "paused", claimedBy: null });
  // The first two groups went out, and the third did not.
  expect(sent).toHaveLength(20);
  const unsure = paused.steps.filter(({ status }) => status === "waiting");
  expect(unsure).toMatchObject([{ itemIndex: 11, error: { kind: "unknown" } }]);

  // Without an answer from a person, going on sends nothing.
  await t.database().run.update({
    where: { id: paused.id },
    data: { status: "queued" },
  });
  await t.settled([paused.id]);
  expect((await t.run(paused.id)).status).toBe("paused");
  expect(sent).toHaveLength(20);

  // “It did not arrive”: the row goes away, and the item is sent again.
  await t.database().runStep.deleteMany({
    where: { runId: paused.id, itemIndex: 11 },
  });
  await t.database().run.update({
    where: { id: paused.id },
    data: { status: "queued" },
  });
  await t.settled([paused.id]);
  expect((await t.run(paused.id)).status).toBe("succeeded");
  expect(sent).toHaveLength(26);

  silences = 0;
  sent.length = 0;
  const again = await runToEnd(resends, numbers(12));
  expect(again.run.status).toBe("succeeded");
  expect(sent.filter((number) => number === 11)).toHaveLength(2);
  expect(sent).toHaveLength(13);
});

test("a run whose worker died while sending asks, or sends with the same keys", async () => {
  const workspace = await t.workspace();
  const keys: string[] = [];
  const resume = async (type: string, settings: JsonObject = {}) => {
    const w = await t.workflow(
      workspace,
      [["send", type, { ...n("begin"), ...settings }]],
      ["begin > send"],
    );
    const [id = ""] = await t.start(w, numbers(4));
    // Items 0 to 2 were on their way. Item 1 had failed once before that.
    await t.database().run.update({
      where: { id },
      data: { inFlight: { stepId: "send", itemIndexes: [0, 1, 2] } },
    });
    await t.database().runStep.create({
      data: {
        workspaceId: workspace,
        runId: id,
        nodeId: "send",
        itemIndex: 1,
        status: "waiting",
        attempts: 1,
        error: { kind: "temporary", message: "try later" },
      },
    });
    return id;
  };
  // The settings may decide it too, as for a request that only reads.
  const asking = [await resume("ask"), await resume("either")];
  const resending = [
    await resume("safe"),
    await resume("either", { reads: "yes" }),
  ];
  work({
    answer: ({ body }) => void keys.push((body as { key: string }).key),
  });
  await t.settled([...asking, ...resending]);

  for (const id of asking) {
    expect(await t.run(id)).toMatchObject({ status: "paused", inFlight: null });
    expect(await t.steps(id)).toMatchObject(
      [0, 1, 2].map((itemIndex) => ({
        itemIndex,
        status: "waiting",
        error: { kind: "unknown" },
      })),
    );
  }
  for (const id of resending) {
    expect((await t.run(id)).status).toBe("succeeded");
  }
  expect(keys.toSorted()).toEqual(
    resending
      .flatMap((id) => [0, 1, 2, 3].map((i) => `${id}:send:${i}`))
      .toSorted(),
  );
});

test("a write whose answer is too long is asked about, and never counts as failed", async () => {
  const workspace = await t.workspace();
  const tooLong = new AnswerTooLargeError("more than 5 MB");
  let sent: number[] = [];
  work({
    answer: (request) => {
      sent.push(sentNumber(request));
      if (sentNumber(request) === 2) throw tooLong;
      // Next to it, the error of another one must not speak for it.
      throw new PermanentError("no such chat");
    },
  });
  // One node says which item failed, and the other lets the first error out.
  for (const [type, items, unsure] of [
    ["ask", [1, 2, 3], [2]],
    ["careless", [2], [2]],
    ["careless", [1, 2, 3], [1, 2, 3]],
  ] as const) {
    sent = [];
    const w = await t.workflow(
      workspace,
      [["send", type, n("begin")]],
      ["begin > send"],
    );
    const { run, steps } = await runToEnd(
      w,
      items.map((n) => ({ n })),
    );
    expect(run.status, type).toBe("paused");
    expect(
      steps
        .filter(({ status }) => status === "waiting")
        .map(({ itemIndex, error }) => [
          items[itemIndex],
          (error as { kind: string }).kind,
        ]),
    ).toEqual(unsure.map((number) => [number, "unknown"]));
    expect(sent).toHaveLength(items.length);
  }
});

test("a write that throws never repeats what may have arrived", async () => {
  vi.spyOn(console, "error").mockImplementation(() => {});
  const workspace = await t.workspace();
  const w = await t.workflow(
    workspace,
    [["send", "careless", n("begin")]],
    ["begin > send"],
  );
  let arrived: number[] = [];
  let fault: ((n: number) => Error | null) | null = null;
  let answer: ReturnType<Answer>;
  work({
    answer: async (request) => {
      const number = sentNumber(request);
      const error = fault?.(number);
      // The others arrive first, and the last ones only after the node threw.
      await pause(number * 3);
      if (error) throw error;
      arrived.push(number);
      return answer;
    },
  });
  const send = async (count: number) => {
    arrived = [];
    const { id, run, steps } = await runToEnd(w, numbers(count));
    await pause(50);
    const kinds = steps.map(({ error }) => (error as { kind: string })?.kind);
    return { id, status: run.status, kinds: [...new Set(kinds)] };
  };

  // One of ten is refused, and the node lets that error out for all ten.
  for (const error of [
    new BusyError("slow down", 1),
    new TemporaryError("try later"),
    new SignInExpiredError("sign in"),
    new PermanentError("no such chat"),
  ]) {
    fault = (number) => (number === 5 ? error : null);
    expect(await send(10)).toMatchObject({
      status: "paused",
      kinds: ["unknown"],
    });
    expect(new Set(arrived).size).toBe(arrived.length);
  }

  // The node breaks on the answer, but every item had arrived.
  fault = null;
  answer = { body: { broken: true } };
  expect(await send(10)).toMatchObject({
    status: "paused",
    kinds: ["unknown"],
  });
  expect(arrived).toHaveLength(10);

  // With one request, the error speaks for all there is.
  answer = undefined;
  let refusals = 0;
  fault = () => (refusals++ < 2 ? new BusyError("slow down", 1) : null);
  expect((await send(1)).status).toBe("succeeded");
  expect(arrived).toEqual([0]);
  // Nothing got through at all, so all of them can go again.
  refusals = -4;
  fault = () => (refusals++ < 0 ? new BusyError("slow down", 1) : null);
  expect((await send(4)).status).toBe("succeeded");
  expect(arrived.toSorted()).toEqual([0, 1, 2, 3]);
});

test("a write that threw cannot start another request", async () => {
  vi.spyOn(console, "error").mockImplementation(() => {});
  const w = await t.workflow(
    await t.workspace(),
    [
      ["send", "late", n("begin")],
      ["read", "rows", { count: "1", size: "1" }],
    ],
    ["begin > send", "begin > read"],
  );
  const methods: string[] = [];
  work({
    // The run is still busy with the next step when the node tries to send.
    answer: async ({ method }) => {
      methods.push(method);
      await pause(200);
      return undefined;
    },
  });
  expect((await runToEnd(w)).run.status).toBe("done_with_errors");
  expect(methods).toEqual(["GET"]);
});

test("what was paid for is saved before the wait for a retry", async () => {
  const w = await t.workflow(
    await t.workspace(),
    [["ai", "think-each", n("begin")]],
    ["begin > ai"],
  );
  const asked: number[] = [];
  let isBusy = true;
  const options = {
    settings: { firstRetryMs: 1_500 },
    answer: (request: Parameters<Answer>[0]) => {
      asked.push(sentNumber(request));
      if (sentNumber(request) === 3 && isBusy) throw new BusyError("busy", 1);
      return undefined;
    },
  };
  const first = work(options);
  const [id = ""] = await t.start(w, numbers(5));
  await until(async () => (await t.steps(id)).length > 0);
  const where = { workspaceId: w.workspaceId };
  const cost = async () =>
    Number((await t.database().usage.findFirst({ where }))?.costUsd);
  expect(await cost()).toBeCloseTo(0.04);
  expect((await t.run(id)).status).toBe("running");

  // Another worker goes on from what was saved, and pays only for the last one.
  await t.database().run.update({
    where: { id },
    data: { claimedBy: "gone", claimExpiresAt: new Date(0) },
  });
  first.stop();
  await first.finished;
  isBusy = false;
  work(options);
  await t.settled([id]);
  expect((await t.run(id)).status).toBe("succeeded");
  expect(asked.toSorted()).toEqual([0, 1, 2, 3, 3, 4]);
  expect(await cost()).toBeCloseTo(0.05);
  expect((await t.steps(id))[0]?.itemOrigins).toHaveLength(5);
});

test("items that were filtered out did not get through", async () => {
  const w = await t.workflow(
    await t.workspace(),
    [
      ["unpaid", "sort", n("begin")],
      ["remind", "ask", n("unpaid")],
    ],
    ["begin > unpaid", "unpaid:odd > remind"],
  );
  work({
    answer: () => {
      throw new PermanentError("No such number");
    },
  });
  expect((await runToEnd(w, numbers(4))).run.status).toBe("failed");
});

test("a run whose other items had nothing left to do is done with errors", async () => {
  const w = await t.workflow(
    await t.workspace(),
    [
      ["send", "ask", n("begin")],
      ["unpaid", "sort", n("send")],
      ["remind", "safe", n("unpaid")],
    ],
    ["begin > send", "send > unpaid", "unpaid:odd > remind"],
  );
  const refused = new Set([2]);
  work({
    answer: (request) => {
      if (refused.has(sentNumber(request))) throw new PermanentError("No");
      return undefined;
    },
  });
  const even = [{ n: 2 }, { n: 4 }];
  expect((await runToEnd(w, even)).run.status).toBe("done_with_errors");
  refused.add(4);
  expect((await runToEnd(w, even)).run.status).toBe("failed");
});

test("a short outage of our own services is tried again", async () => {
  const workspaceId = await t.workspace();
  const { id: connectionId } = await t.database().connection.create({
    data: {
      workspaceId,
      app: "example",
      name: "Example",
      encryptedData: Buffer.from('{"token":"old"}'),
      lockedKey: Buffer.from(""),
      masterKeyVersion: "1",
    },
  });
  const w = await t.workflow(
    workspaceId,
    [["me", "signed", n("begin"), connectionId]],
    ["begin > me"],
  );
  const adapters = t.adapters();
  const { open } = adapters.keys;
  let openings = 0;
  let renewals = 0;
  let isAccepted = false;
  adapters.keys.open = async (...args) => {
    openings += 1;
    if (openings === 1) throw new Error("The key service is away");
    return open(...args);
  };
  adapters.connections.refresh = async (_workspaceId, refused) => {
    renewals += 1;
    if (renewals === 1) throw new Error("The database is away");
    isAccepted = true;
    return refused;
  };
  adapters.http.send = async () => {
    if (!isAccepted) throw new SignInExpiredError("Sign in again");
    return { status: 200, headers: {}, body: null };
  };
  const first = work({ adapters });
  const { run, whole } = await runToEnd(w);
  expect(run.status).toBe("succeeded");
  expect(whole("me")?.attempts).toBe(3);
  first.stop();
  await first.finished;

  // A damaged secret must not end up in the saved error.
  adapters.keys.open = async () => "secret-token";
  work({ adapters });
  const damaged = await runToEnd(w);
  expect(damaged.whole("me")?.error).toEqual({
    kind: "permanent",
    message: "This connection is damaged. Connect it again.",
  });
});

test("saves keys, changes and cost together with the result", async () => {
  const w = await t.workflow(
    await t.workspace(),
    [
      ["think", "think", n("begin")],
      ["think_more", "think", n("begin")],
      ["write", "write", n("begin")],
    ],
    ["begin > think", "think > think_more", "think_more > write"],
  );
  work();
  const { id, run } = await runToEnd(w, numbers(2));
  expect(run.status).toBe("succeeded");

  const where = { workspaceId: w.workspaceId };
  const usage = await t.database().usage.findMany({ where });
  expect(usage).toHaveLength(1);
  expect(Number(usage[0]?.costUsd)).toBe(0.5);
  expect(usage[0]?.runs).toBe(0);
  expect(
    await t
      .database()
      .rememberedItem.findMany({ where, orderBy: { key: "asc" } }),
  ).toMatchObject([
    { nodeId: "write", key: "seen 0" },
    { nodeId: "write", key: "seen 1" },
  ]);
  expect(
    await t.database().ownChange.findMany({ where, orderBy: { place: "asc" } }),
  ).toMatchObject([
    { runId: id, resource: "sheet:1", place: "A0", value: null, depth: 0 },
    { runId: id, resource: "sheet:1", place: "A1", value: 1 },
  ]);
});

test("stop ends the run quietly, and an outcome that cannot work says why", async () => {
  vi.spyOn(console, "error").mockImplementation(() => {});
  const workspace = await t.workspace();
  work();
  const halt = async (outcome: string) =>
    runToEnd(
      await t.workflow(
        workspace,
        [
          ["halt", "halt", { outcome }],
          ["after", "ask", n("begin")],
        ],
        ["begin > halt", "halt > after"],
      ),
    );

  const stopped = await halt("stop");
  expect(stopped.run.status).toBe("succeeded");
  expect(stopped.steps.map(({ nodeId }) => nodeId)).toEqual(["halt"]);

  for (const [outcome, why] of [
    ["wait", "waits for a time that does not exist"],
    ["ask", "asks something that no page can show"],
    ["split", "splits the run without saying that it `splits`"],
  ] as const) {
    const { run, whole } = await halt(outcome);
    expect(run.status).toBe("failed");
    expect(whole("halt")?.error).toEqual({
      kind: "permanent",
      message: `“Halt” ${why}, which is a mistake in the node`,
    });
  }
  const broken = await halt("break");
  expect(broken.run.status).toBe("failed");
  expect(broken.whole("halt")?.error).toMatchObject({ kind: "permanent" });
});

test("renews a refused sign-in once, and otherwise pauses the run", async () => {
  const workspaceId = await t.workspace();
  const connect = async (token: string) =>
    (
      await t.database().connection.create({
        data: {
          workspaceId,
          app: "example",
          name: "Example",
          encryptedData: Buffer.from(JSON.stringify({ token })),
          lockedKey: Buffer.from(""),
          masterKeyVersion: "1",
        },
      })
    ).id;
  const w = await t.workflow(
    workspaceId,
    [["me", "signed", n("begin"), await connect("old")]],
    ["begin > me"],
  );

  const adapters = t.adapters();
  let accepted = "new";
  let refreshes = 0;
  adapters.http = {
    send: async (_request, connection) => {
      if (connection?.secrets.token !== accepted) {
        throw new SignInExpiredError("Sign in again");
      }
      return { status: 200, headers: {}, body: null };
    },
  };
  adapters.connections = {
    ...adapters.connections,
    refresh: async (_workspaceId, refused) => {
      refreshes += 1;
      return {
        ...refused,
        sealed: {
          ...refused.sealed,
          encryptedData: new TextEncoder().encode('{"token":"new"}'),
        },
      };
    },
  };
  const first = work({ adapters });
  const renewed = await runToEnd(w);
  expect(renewed.run.status).toBe("succeeded");
  expect(refreshes).toBe(1);
  expect(renewed.whole("me")?.output).toMatchObject({
    items: [{ token: "new" }],
  });

  accepted = "nothing";
  const refused = await runToEnd(w);
  expect(refused.run.status).toBe("paused");
  expect(refreshes).toBe(2);
  expect(refused.whole("me")).toMatchObject({
    status: "waiting",
    error: { kind: "sign-in-expired" },
  });

  // The customer signed in again, and the run goes on.
  accepted = "new";
  await t.database().run.update({
    where: { id: refused.id },
    data: { status: "queued" },
  });
  await t.settled([refused.id]);
  expect((await t.run(refused.id)).status).toBe("succeeded");
  first.stop();
  await first.finished;

  // The real store finds nothing that could renew this made-up app.
  accepted = "nothing";
  adapters.connections = t.adapters().connections;
  work({ adapters });
  expect((await runToEnd(w)).run.status).toBe("paused");
});

test("a step with an optional login runs without one, but not with one that is gone", async () => {
  const workspaceId = await t.workspace();
  const { id: connectionId } = await t.database().connection.create({
    data: {
      workspaceId,
      app: "example",
      name: "Example",
      encryptedData: Buffer.from('{"token":"mine"}'),
      lockedKey: Buffer.from(""),
      masterKeyVersion: "1",
    },
  });
  const flow = (connection?: string) =>
    t.workflow(
      workspaceId,
      [["me", "maybe-signed", n("begin"), connection]],
      ["begin > me"],
    );
  work();
  const without = await runToEnd(await flow());
  expect(without.whole("me")?.output).toMatchObject({
    items: [{ token: "none" }],
  });
  const withLogin = await flow(connectionId);
  expect((await runToEnd(withLogin)).whole("me")?.output).toMatchObject({
    items: [{ token: "mine" }],
  });
  await t.database().connection.delete({ where: { id: connectionId } });
  const gone = await runToEnd(withLogin);
  expect(gone.run.status).toBe("failed");
  expect(gone.whole("me")?.error).toMatchObject({
    message: expect.stringContaining("no connection to example"),
  });
});

test("sends a node that is described as one request", async () => {
  const workspaceId = await t.workspace();
  const { id: connectionId } = await t.database().connection.create({
    data: {
      workspaceId,
      app: "example",
      name: "Example",
      encryptedData: Buffer.from('{"token":"12:ab"}'),
      lockedKey: Buffer.from(""),
      masterKeyVersion: "1",
    },
  });
  const w = await t.workflow(
    workspaceId,
    [
      [
        "send",
        "request",
        { to: "../@<begin.to>@", n: "@<begin.n>@" },
        connectionId,
      ],
    ],
    ["begin > send"],
  );
  const requests: Parameters<Answer>[0][] = [];
  let status = 200;
  let body: JsonObject | string = { id: 7 };
  work({
    answer: (request) => {
      requests.push(request);
      return { status, body };
    },
  });
  const [id = ""] = await t.start(w, [{ to: "a/b", n: 5 }]);
  await t.settled([id]);
  expect((await t.run(id)).status).toBe("succeeded");
  expect(requests).toEqual([
    {
      method: "POST",
      url: "https://outside.test/bot12:ab/to/..%2Fa%2Fb",
      query: undefined,
      headers: { "Idempotency-Key": `${id}:send:0` },
      body: { n: 5, text: "Number 5" },
    },
  ]);
  expect(
    (await t.steps(id)).find((step) => step.itemIndex === 0)?.output,
  ).toEqual({ kind: "full", items: [{ id: 7, text: "Sent as 7" }] });

  // Refused for good is a failure. A broken server may have done it anyway.
  status = 400;
  expect((await runToEnd(w)).run.status).toBe("failed");
  status = 502;
  expect((await runToEnd(w)).run.status).toBe("paused");
  // Accepted, with an answer that makes no sense. It must not go out again.
  status = 200;
  body = "<html>";
  expect((await runToEnd(w)).run.status).toBe("paused");
});

test("a connection of another workspace is as good as missing", async () => {
  const { id: theirs } = await t.database().connection.create({
    data: {
      workspaceId: await t.workspace(),
      app: "example",
      name: "Example",
      encryptedData: Buffer.from('{"token":"secret"}'),
      lockedKey: Buffer.from(""),
      masterKeyVersion: "1",
    },
  });
  const ours = await t.workspace();
  const store = t.adapters().connections;
  expect((await store.read(ours, [theirs, "not an id"])).size).toBe(0);

  const w = await t.workflow(
    ours,
    [["me", "signed", n("begin"), theirs]],
    ["begin > me"],
  );
  work();
  const { run, whole } = await runToEnd(w);
  expect(run.status).toBe("failed");
  expect(whole("me")?.error).toMatchObject({
    message: expect.stringContaining("no connection to example"),
  });
});

test("keeps a large output in a file, and reads it back after a restart", async () => {
  const workspaceId = await t.workspace();
  const w = await t.workflow(
    workspaceId,
    [
      ["read", "rows", { count: "300", size: "1000" }],
      ["send", "ask", { n: "@<read.n>@" }],
    ],
    ["begin > read", "read > send"],
  );
  const sent: number[] = [];
  const answer: Answer = async (request) => {
    if (request.method === "GET") return;
    await pause(5);
    sent.push(sentNumber(request));
  };
  const first = work({ answer });
  const [id = ""] = await t.start(w);
  await until(() => sent.length > 50);
  first.stop();
  await first.finished;
  expect((await t.run(id)).status).toBe("queued");
  const [read] = await t.steps(id);
  const output = read?.output as { kind: string; key: string; count: number };
  expect(output).toMatchObject({ kind: "file", count: 300 });
  expect(output.key.startsWith(`runs/${id}/read-`)).toBe(true);
  await expect(t.files.read(await t.workspace(), output.key)).rejects.toThrow();
  await expect(
    t.files.read(workspaceId, `../${workspaceId}x/key`),
  ).rejects.toThrow("cannot lead out");

  work({ answer });
  await t.settled([id]);
  expect(sent.toSorted((a, b) => a - b)).toEqual(
    numbers(300).map(({ n }) => n),
  );
});

test("saves text that Postgres would refuse", async () => {
  const w = await t.workflow(
    await t.workspace(),
    [["send", "ask", n("begin")]],
    ["begin > send"],
  );
  work({
    answer: () => {
      throw new PermanentError(`Bad \0 text \ud83d and a real \\u0000`);
    },
  });
  const { steps } = await runToEnd(w);
  expect(steps[0]?.error).toMatchObject({
    message: "Bad  text \ufffd and a real \\u0000",
  });
});

test("stops at the limits for steps and for time", async () => {
  const w = await t.workflow(
    await t.workspace(),
    [["send", "ask", n("begin")]],
    ["begin > send"],
  );
  let sent = 0;
  const first = work({
    settings: { stepsPerRun: 15 },
    answer: () => {
      sent += 1;
      return undefined;
    },
  });
  const long = await runToEnd(w, numbers(30));
  expect(long.run.status).toBe("failed");
  // Refused before the first send, so a shorter list repeats nothing.
  expect(sent).toBe(0);
  expect(long.steps).toHaveLength(1);
  expect(long.whole("send")?.error).toMatchObject({
    message: expect.stringContaining("the limit of 15"),
  });
  first.stop();
  await first.finished;

  // The time already worked counts, so a restart does not begin again.
  let isLate = false;
  work({
    settings: { activeMsPerRun: 60_000, saveEveryMs: 50 },
    answer: async () => {
      isLate = true;
      await pause(500);
    },
  });
  const [id = ""] = await t.start(w, numbers(3));
  await t.database().run.update({ where: { id }, data: { activeMs: 59_800 } });
  await t.settled([id]);
  expect(isLate).toBe(true);
  const run = await t.run(id);
  expect(run.status).toBe("failed");
  expect(run.activeMs).toBeGreaterThanOrEqual(59_990);
  const steps = await t.steps(id);
  expect(
    steps.filter(({ itemIndex }) => itemIndex >= 0).map(({ error }) => error),
  ).toMatchObject([
    { kind: "unknown" },
    { kind: "unknown" },
    { kind: "unknown" },
  ]);
});

test("a run whose results are too large for the memory fails, and no other does", async () => {
  const bytes = (count: number) => ({
    megabytesOfResultsPerRun: count / 1024 / 1024,
  });
  const tooLarge = {
    status: "failed",
    error: { message: expect.stringContaining("too large") },
  };
  const workspace = await t.workspace();
  const used = await t.workflow(
    workspace,
    [
      ["send", "ask", n("begin")],
      ["after", "pass", n("send")],
    ],
    ["begin > send", "send > after"],
  );
  const unused = await t.workflow(
    workspace,
    [["send", "ask", n("begin")]],
    ["begin > send"],
  );
  const rows = await t.workflow(
    workspace,
    [
      ["read", "rows", { count: "300", size: "1000" }],
      ["send", "ask", n("read")],
    ],
    ["begin > read", "read > send"],
  );
  let sent: number[] = [];
  let isBusy = false;
  const answer: Answer = (request) => {
    if (request.method === "GET") return undefined;
    if (isBusy && sentNumber(request) >= 10) {
      throw new BusyError("slow down", 60_000);
    }
    sent.push(sentNumber(request));
    return undefined;
  };

  // The answer to each item takes 21 or 22 bytes, and ten go out together.
  const small = work({ settings: bytes(300), answer });
  const large = await runToEnd(used, numbers(40));
  expect(large.run.status).toBe("failed");
  expect(sent).toHaveLength(20);
  expect(large.steps.filter(({ itemIndex }) => itemIndex >= 0)).toHaveLength(
    20,
  );
  expect(large.whole("send")).toMatchObject(tooLarge);
  // What no later step uses is not held, so it does not count.
  expect((await runToEnd(unused, numbers(40))).run.status).toBe("succeeded");
  expect((await runToEnd(used, numbers(9))).run.status).toBe("succeeded");
  const read = await runToEnd(rows);
  expect(read.run.status).toBe("failed");
  expect(read.steps).toMatchObject([{ nodeId: "read", ...tooLarge }]);
  small.stop();
  await small.finished;

  // What was saved before a restart counts too, before anything else is sent,
  // and before a large file is read.
  isBusy = true;
  sent = [];
  const roomy = work({ answer });
  const ids = [...(await t.start(used, numbers(20))), ...(await t.start(rows))];
  await until(
    async () =>
      (await t.database().run.count({
        where: { id: { in: ids }, wakeAt: { gt: new Date() } },
      })) === 2,
  );
  roomy.stop();
  await roomy.finished;
  expect(sent).toHaveLength(20);
  isBusy = false;
  await t.database().run.updateMany({
    where: { id: { in: ids } },
    data: { wakeAt: new Date() },
  });
  work({ settings: bytes(200), answer });
  await t.settled(ids);
  expect(sent).toHaveLength(20);
  for (const id of ids) {
    expect((await t.run(id)).status).toBe("failed");
    const step = (await t.steps(id)).find(
      ({ nodeId, itemIndex }) => nodeId === "send" && itemIndex === -1,
    );
    expect(step).toMatchObject(tooLarge);
  }
});

test("a stop request ends the run before the next send", async () => {
  const w = await t.workflow(
    await t.workspace(),
    [["send", "one-by-one", n("begin")]],
    ["begin > send"],
  );
  const sent: number[] = [];
  let id = "";
  work({
    answer: async (request) => {
      sent.push(sentNumber(request));
      if (sent.length === 2) {
        await t.database().run.update({
          where: { id },
          data: { stopRequested: true },
        });
      }
    },
  });
  [id = ""] = await t.start(w, numbers(5));
  await t.settled([id]);
  expect((await t.run(id)).status).toBe("stopped");
  expect(sent).toHaveLength(2);
  expect(await t.steps(id)).toHaveLength(2);
});

test("ten failures in a row pause the workflow, but not those of test runs", async () => {
  const workspace = await t.workspace();
  const steps = [["pass", "pass", { n: "none @<begin.n>@" }]] as never;
  const real = await t.workflow(workspace, steps, ["begin > pass"]);
  const tried = await t.workflow(workspace, steps, ["begin > pass"], {
    isPrivate: true,
  });
  work();
  const pausedAt = async ({ workflowId }: { workflowId: string }) =>
    t.database().workflow.findUniqueOrThrow({ where: { id: workflowId } });

  await t.settled(await t.start(real, [{ n: 1 }], 9));
  expect((await pausedAt(real)).pausedAt).toBeNull();
  await t.settled(await t.start(real));
  expect(await pausedAt(real)).toMatchObject({
    pausedAt: expect.any(Date),
    pauseReason: "failures",
  });

  await t.settled(await t.start(tried, [{ n: 1 }], 11));
  expect((await pausedAt(tried)).pausedAt).toBeNull();
});

test("a run that keeps breaking its worker fails in the end", async () => {
  const w = await t.workflow(
    await t.workspace(),
    [["pass", "pass", n("begin")]],
    ["begin > pass"],
  );
  const [id = ""] = await t.start(w);
  await t.database().run.update({ where: { id }, data: { attempts: 5 } });
  work({ nodes: testNodes() });
  await t.settled([id]);
  expect((await t.run(id)).status).toBe("failed");
  expect(await t.steps(id)).toMatchObject([
    {
      nodeId: "pass",
      error: {
        message: "The worker stopped 5 times while it was running this step",
      },
    },
  ]);
});

/** The row that a worker saved for an item before the run went back to the queue. */
const savedItem = (
  { workspaceId }: { workspaceId: string },
  runId: string,
  nodeId: string,
) => ({
  workspaceId,
  runId,
  nodeId,
  itemIndex: 0,
  status: "succeeded" as const,
  output: { kind: "full", items: [{ n: 1, sent: true }] },
  itemOrigins: [[["begin", 0]]],
  attempts: 1,
});

test("a run is loaded without what no step refers to, and to end it without any output", async () => {
  const w = await t.workflow(
    await t.workspace(),
    [
      ["used", "ask", n("begin")],
      ["unused", "ask", n("used")],
      ["last", "ask", n("begin")],
    ],
    ["begin > used", "used > unused", "unused > last"],
  );
  const [id = ""] = await t.start(w);
  await t.database().runStep.createMany({
    data: [savedItem(w, id, "used"), savedItem(w, id, "unused")],
  });
  const { runs } = t.adapters();
  const [claim] = await runs.claimRuns({
    workerId: "one",
    atMost: 1,
    runsAtOncePerWorkspace: 1,
    runsAtOncePerWorkflow: 1,
    claimForMs: 30_000,
  });
  if (!claim) throw new Error("Nothing was claimed");
  const outputs = async (withOutputs: boolean) => {
    const run = await runs.loadRun(claim, { withWorkflow: false, withOutputs });
    return Object.fromEntries(
      run?.steps.map(({ stepId, output }) => [stepId, output?.kind]) ?? [],
    );
  };
  expect(await outputs(true)).toEqual({ used: "full", unused: undefined });
  expect(await outputs(false)).toEqual({ used: undefined, unused: undefined });
});

test("a run that can never be loaded fails in the end, can be stopped, and lets the next one go", async () => {
  vi.spyOn(console, "error").mockImplementation(() => {});
  const w = await t.workflow(
    await t.workspace(),
    [["pass", "pass", n("begin")]],
    ["begin > pass"],
  );
  const [fails = ""] = await t.start(w);
  const [stops = ""] = await t.start(w);
  const [next = ""] = await t.start(w);
  const adapters = t.adapters();
  const { loadRun } = adapters.runs;
  const tries = new Map<string, number>();
  adapters.runs.loadRun = async (claim, parts) => {
    if (claim.runId === next) return loadRun(claim, parts);
    tries.set(claim.runId, (tries.get(claim.runId) ?? 0) + 1);
    throw new Error("Too large to load");
  };
  work({ adapters, settings: { claimForMs: 100, lookEveryMs: 20 } });

  await until(async () => (await t.run(fails)).status === "failed");
  expect(tries.get(fails)).toBe(6);
  await until(() => tries.has(stops));
  await stopRun(t.database(), { workspaceId: w.workspaceId, runId: stops });
  await t.settled([stops, next]);
  expect((await t.run(stops)).status).toBe("stopped");
  expect((await t.run(next)).status).toBe("succeeded");
});

test("a run that is stopped after its worker died says what may have been sent", async () => {
  const w = await t.workflow(
    await t.workspace(),
    [["send", "ask", n("begin")]],
    ["begin > send"],
  );
  const [id = ""] = await t.start(w);
  await t.database().run.update({
    where: { id },
    data: {
      stopRequested: true,
      inFlight: { stepId: "send", itemIndexes: [0] },
    },
  });
  const sent: unknown[] = [];
  work({ answer: ({ body }) => void sent.push(body) });
  await t.settled([id]);
  expect((await t.run(id)).status).toBe("stopped");
  expect(sent).toEqual([]);
  expect(await t.steps(id)).toMatchObject([
    {
      nodeId: "send",
      itemIndex: 0,
      status: "failed",
      error: { message: expect.stringContaining("may or may not") },
    },
  ]);
});

test("a run of a split reads the list that was split only if a later step refers to it", async () => {
  const adapters = t.adapters();
  let reads = 0;
  adapters.files = {
    ...t.files,
    read: (...file) => {
      reads += 1;
      return t.files.read(...file);
    },
  };
  work({ adapters });
  const workspace = await t.workspace();
  const readsWith = async (step: string) => {
    const w = await t.workflow(
      workspace,
      [
        ["rows", "rows", { count: 3, size: 100_000 }],
        ["cut", "split", n("rows")],
        ["send", "ask", n(step)],
      ],
      ["begin > rows", "rows > cut", "cut > send"],
    );
    reads = 0;
    const [parent = ""] = await t.start(w);
    const parts = { parentRunId: parent, status: "succeeded" as const };
    await until(
      async () => (await t.database().run.count({ where: parts })) === 3,
    );
    return reads;
  };
  expect(await readsWith("cut")).toBe(0);
  expect(await readsWith("rows")).toBe(3);
});
