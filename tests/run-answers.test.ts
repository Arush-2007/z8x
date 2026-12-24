import {
  answerUnsure,
  runAgain,
  stopRun,
  tryAgain,
  type UnsureAnswer,
} from "@z8x/adapters/postgres";
import type { SavedError } from "@z8x/core/contracts";
import {
  BusyError,
  NoAnswerError,
  SignInExpiredError,
} from "@z8x/core/node-format";
import { nodes } from "@z8x/nodes";
import { afterAll, beforeAll, expect, test } from "vitest";
import { type Answer, engineTest, numbers, sentNumber } from "./engine/setup";

const t = engineTest();
beforeAll(t.findUrl);

let worker: ReturnType<typeof t.worker> | undefined;
const stopWork = async () => {
  worker?.stop();
  await worker?.finished;
};
afterAll(stopWork);

/** One worker at a time, so that no other answers in its place. */
async function work(options: Parameters<typeof t.worker>[0]) {
  await stopWork();
  worker = t.worker(options);
}

const n = (step: string) => ({ n: `@<${step}.n>@` });

/**
 * Sends three items to `send`, whose app says nothing for the ones in `lost`, and
 * then goes on to `after`, whose number is `value`.
 */
async function pausedRun({
  lost = [1],
  value = "@<begin.n>@",
}: {
  lost?: number[];
  value?: string;
} = {}) {
  const workspaceId = await t.workspace();
  const w = await t.workflow(
    workspaceId,
    [
      ["send", "ask", n("begin")],
      ["after", "safe", { n: value }],
    ],
    ["begin > send", "send > after"],
  );
  const sent: Record<string, number[]> = { ask: [], safe: [] };
  const silent = new Set(lost);
  const answer: Answer = (request) => {
    const number = sentNumber(request);
    const type = request.url.split("/").at(-1) ?? "";
    sent[type]?.push(number);
    if (type === "ask" && silent.delete(number)) {
      throw new NoAnswerError("The app did not answer");
    }
    return undefined;
  };
  await work({ answer });
  const [runId = ""] = await t.start(w, numbers(3));
  await t.settled([runId]);
  expect((await t.run(runId)).status).toBe("paused");
  const scope = { workspaceId, runId };
  return {
    ...scope,
    sent,
    say: (itemIndex: number, answer: UnsureAnswer) =>
      answerUnsure(t.database(), {
        ...scope,
        stepId: "send",
        itemIndex,
        answer,
      }),
    /** What became of the run in the end. */
    async end() {
      await t.settled([runId]);
      const steps = await t.steps(runId);
      const whole = (id: string) =>
        steps.find(
          ({ nodeId, itemIndex }) => nodeId === id && itemIndex === -1,
        );
      const errorOf = (id: string, at: number) =>
        steps.find(({ nodeId, itemIndex }) => nodeId === id && itemIndex === at)
          ?.error as SavedError | null | undefined;
      return { run: await t.run(runId), whole, errorOf };
    },
  };
}

test("“It arrived” sends nothing again, and the later steps run", async () => {
  const p = await pausedRun();
  expect(await p.say(1, "arrived")).toBe("goes-on");
  const { run, whole } = await p.end();
  expect(run).toMatchObject({ status: "succeeded", stopRequested: false });
  expect(whole("send")).toMatchObject({ status: "succeeded", error: null });
  expect(p.sent.ask?.toSorted()).toEqual([0, 1, 2]);
  // The item that was in doubt goes on as itself.
  expect(p.sent.safe?.toSorted()).toEqual([0, 1, 2]);
});

test("after “It arrived”, a step that needs the answer fails and says why", async () => {
  const p = await pausedRun({ value: "@<send.n>@" });
  await p.say(1, "arrived");
  const { run, whole, errorOf } = await p.end();
  expect(run.status).toBe("done_with_errors");
  expect(whole("send")?.status).toBe("succeeded");
  expect(p.sent.safe?.toSorted()).toEqual([0, 2]);
  expect(errorOf("after", 1)).toMatchObject({
    kind: "permanent",
    message: expect.stringContaining(
      "A person said that it arrived, but what the app answered is not known",
    ),
  });
});

test("“Send again” sends that item once more, and no other", async () => {
  const p = await pausedRun({ value: "@<send.n>@" });
  expect(await p.say(1, "send-again")).toBe("goes-on");
  const { run } = await p.end();
  expect(run.status).toBe("succeeded");
  expect(p.sent.ask?.toSorted()).toEqual([0, 1, 1, 2]);
  expect(p.sent.safe?.toSorted()).toEqual([0, 1, 2]);
});

test("“Go on without it” never sends that item, nor its later steps", async () => {
  const p = await pausedRun();
  expect(await p.say(1, "go-on-without")).toBe("goes-on");
  const { run, errorOf } = await p.end();
  expect(run.status).toBe("done_with_errors");
  expect(errorOf("send", 1)?.message).toBe(
    "A person said that this did not arrive",
  );
  expect(p.sent.ask?.toSorted()).toEqual([0, 1, 2]);
  expect(p.sent.safe?.toSorted()).toEqual([0, 2]);
});

test("the run waits for the last answer, and different answers mix", async () => {
  const p = await pausedRun({ lost: [0, 1, 2] });
  expect(await p.say(0, "arrived")).toBe("answered");
  expect(await p.say(2, "go-on-without")).toBe("answered");
  expect((await t.run(p.runId)).status).toBe("paused");
  expect(p.sent.safe).toEqual([]);
  expect(await p.say(1, "send-again")).toBe("goes-on");
  const { run } = await p.end();
  expect(run.status).toBe("done_with_errors");
  expect(p.sent.ask?.toSorted()).toEqual([0, 1, 1, 2]);
  expect(p.sent.safe?.toSorted()).toEqual([0, 1]);
});

test("people who answer at the same moment never leave the run behind", async () => {
  for (let round = 0; round < 5; round += 1) {
    const p = await pausedRun({ lost: [0, 1, 2] });
    const results = await Promise.all([
      p.say(0, "arrived"),
      p.say(1, "arrived"),
      p.say(2, "arrived"),
      // Two people press different buttons for the same item.
      p.say(2, "go-on-without"),
    ]);
    expect(results.toSorted()).toEqual([
      "answered",
      "answered",
      "goes-on",
      "too-late",
    ]);
    await p.end();
    expect(p.sent.ask).toHaveLength(3);
  }
});

test("an answer that comes too late changes nothing", async () => {
  const p = await pausedRun();
  // An item that is not in doubt, and one that is not there.
  expect(await p.say(0, "send-again")).toBe("too-late");
  expect(await p.say(50, "arrived")).toBe("too-late");
  expect(await stopRun(t.database(), p)).toBe("stopped");
  expect(await p.say(1, "send-again")).toBe("too-late");
  expect((await t.run(p.runId)).status).toBe("stopped");
  expect(p.sent.ask).toHaveLength(3);
});

test("nobody answers for another workspace", async () => {
  const p = await pausedRun();
  const other = { workspaceId: await t.workspace(), runId: p.runId };
  const database = t.database();
  for (const answer of ["arrived", "send-again", "go-on-without"] as const) {
    expect(
      await answerUnsure(database, {
        ...other,
        stepId: "send",
        itemIndex: 1,
        answer,
      }),
    ).toBeNull();
  }
  expect(await tryAgain(database, other)).toBeNull();
  expect(await stopRun(database, other)).toBeNull();
  expect(await runAgain(database, { ...other, nodes })).toBeNull();
  expect((await t.run(p.runId)).status).toBe("paused");
});

test("“Try again” goes on after a sign-in was renewed", async () => {
  const p = await pausedRun();
  // This one waits for an answer, which trying again must not skip.
  expect(await tryAgain(t.database(), p)).toBe("too-late");

  const s = await signedRun();
  expect((await t.run(s.runId)).status).toBe("paused");
  expect(await tryAgain(t.database(), s)).toBe("goes-on");
  await t.settled([s.runId]);
  expect((await t.run(s.runId)).status).toBe("paused");
  s.signIn();
  expect(await tryAgain(t.database(), s)).toBe("goes-on");
  await t.settled([s.runId]);
  expect((await t.run(s.runId)).status).toBe("succeeded");
  expect(await tryAgain(t.database(), s)).toBe("too-late");
});

/** A run whose sign-in has expired, and what happens before the app says so. */
async function signedRun(
  before: (w: Workflow) => Promise<void> = async () => {},
) {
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
  let isSignedIn = false;
  await work({
    answer: async () => {
      await before(w);
      if (!isSignedIn) throw new SignInExpiredError("Sign in again");
      return undefined;
    },
  });
  const [runId = ""] = await t.start(w);
  await t.settled([runId]);
  return {
    workspaceId,
    runId,
    signIn: () => {
      isSignedIn = true;
    },
  };
}

type Workflow = Awaited<ReturnType<typeof t.workflow>>;

test("Stop is not lost when the last step pauses the run", async () => {
  const stop = async ({ workspaceId, workflowId }: Workflow) => {
    const { id: runId } = await t.database().run.findFirstOrThrow({
      where: { workflowId },
    });
    expect(await stopRun(t.database(), { workspaceId, runId })).toBe(
      "stopping",
    );
  };
  const isStopped = {
    status: "stopped",
    claimedBy: null,
    finishedAt: expect.any(Date),
  };
  const expired = await signedRun(stop);
  expect(await t.run(expired.runId)).toMatchObject(isStopped);

  // The same for a send without an answer, and for one that is tried again later.
  for (const error of [
    new NoAnswerError("The app did not answer"),
    new BusyError("Too busy", 60_000),
  ]) {
    const w = await t.workflow(
      await t.workspace(),
      [["send", "ask", n("begin")]],
      ["begin > send"],
    );
    await work({
      answer: async () => {
        await stop(w);
        throw error;
      },
    });
    const [id = ""] = await t.start(w);
    await t.settled([id]);
    expect(await t.run(id)).toMatchObject(isStopped);
  }
});
