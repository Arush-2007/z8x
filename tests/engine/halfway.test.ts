/** What the engine gives to a `write` that has done one half of its work. */
import type { Adapters } from "@z8x/core/contracts";
import {
  NoAnswerError,
  type NodeTools,
  PermanentError,
  SignInExpiredError,
} from "@z8x/core/node-format";
import { beforeAll, expect, onTestFinished, test, vi } from "vitest";
import { engineTest, numbers, pause, testNodes, until } from "./setup";

const t = engineTest();
beforeAll(t.findUrl);

const n = { n: "@<begin.n>@" };

/** A run of a step in two parts, and what went out with which login. */
async function start(
  halfway: (tools: NodeTools) => Promise<void>,
  { type = "two-parts", items = numbers(1), settings = {} } = {},
) {
  const workspaceId = await t.workspace();
  const connect = async (name: string, workspace = workspaceId) =>
    (
      await t.database().connection.create({
        data: {
          workspaceId: workspace,
          app: "example",
          name,
          encryptedData: Buffer.from(JSON.stringify({ token: `${name} old` })),
          lockedKey: Buffer.from(""),
          masterKeyVersion: "1",
        },
      })
    ).id;
  const [own, other] = [await connect("own"), await connect("other")];
  await connect("foreign", await t.workspace());

  const adapters = t.adapters();
  const sent: string[] = [];
  adapters.http = {
    send: async ({ url }, connection) => {
      sent.push(`${url.split("/").at(-1)} ${connection?.secrets.token}`);
      return { status: 200, headers: {}, body: null };
    },
  };
  const refresh = vi.fn<Adapters["connections"]["refresh"]>(
    async (_workspaceId, refused) => ({
      ...refused,
      sealed: {
        ...refused.sealed,
        encryptedData: new TextEncoder().encode('{"token":"own new"}'),
      },
    }),
  );
  adapters.connections = { ...adapters.connections, refresh };

  const w = await t.workflow(
    workspaceId,
    [
      ["parts", type, n, own],
      ["me", "signed", { n: "@<parts.n>@" }, own],
      ["them", "signed", { n: "@<parts.n>@" }, other],
    ],
    ["begin > parts", "parts > me", "parts > them"],
  );
  const worker = t.worker({
    adapters,
    nodes: testNodes({ halfway }),
    settings,
  });
  onTestFinished(async () => {
    worker.stop();
    await worker.finished;
  });
  const [id = ""] = await t.start(w, items);
  return {
    id,
    own,
    workspaceId,
    sent,
    refresh,
    worker,
    /** The end of the run, and the error of the first item of the step. */
    ended: async () => {
      await t.settled([id]);
      const steps = await t.steps(id);
      return {
        status: (await t.run(id)).status,
        error: steps.find(
          ({ nodeId, itemIndex }) => nodeId === "parts" && itemIndex === 0,
        )?.error as { kind: string; message: string } | null | undefined,
      };
    },
  };
}

test("a step renews its own login and goes on, and later steps use the new one", async () => {
  let renewed: unknown;
  const { ended, sent, refresh, own, workspaceId } = await start(
    async ({ halfway }) => {
      renewed = await halfway.renewLogin();
    },
  );
  expect(await ended()).toEqual({ status: "succeeded", error: null });
  expect(sent.toSorted()).toEqual([
    "first own old",
    "me other old",
    "me own new",
    "second own new",
  ]);
  expect(renewed).toEqual({
    id: own,
    app: "example",
    secrets: { token: "own new" },
  });
  expect(refresh).toHaveBeenCalledOnce();
  expect(refresh.mock.calls[0]?.[0]).toBe(workspaceId);
  expect(refresh.mock.calls[0]?.[1]).toMatchObject({ id: own });
});

test("a step cannot name another login to renew", async () => {
  const { ended, refresh, own } = await start(async ({ halfway }) => {
    const [other] = await t.database().connection.findMany({
      where: { name: "other" },
      orderBy: { createdAt: "desc" },
      take: 1,
    });
    // Whatever a node passes, the engine looks only at the step.
    const renew = halfway.renewLogin as (id?: string) => Promise<unknown>;
    await renew(other?.id);
  });
  expect((await ended()).status).toBe("succeeded");
  expect(refresh.mock.calls.map(([, { id }]) => id)).toEqual([own]);
});

test("a node without a login has none to renew, even if its step names one", async () => {
  const { ended, sent, refresh } = await start(
    async ({ halfway }) => {
      await halfway.renewLogin();
    },
    { type: "two-parts-open" },
  );
  expect(await ended()).toMatchObject({
    status: "failed",
    error: { kind: "permanent", message: expect.stringContaining("no login") },
  });
  expect(refresh).not.toHaveBeenCalled();
  expect(sent).toEqual(["first undefined"]);
});

test("all who ask during one call share one renewal", async () => {
  const { ended, refresh } = await start(async ({ halfway }) => {
    await Promise.all([halfway.renewLogin(), halfway.renewLogin()]);
    await halfway.renewLogin();
  });
  expect((await ended()).status).toBe("succeeded");
  expect(refresh).toHaveBeenCalledOnce();
});

test("when the app refuses the renewal, the step is told so and nothing more is sent", async () => {
  const { ended, sent, refresh } = await start(async ({ halfway }) => {
    refresh.mockRejectedValue(new SignInExpiredError("Connect it again"));
    await halfway.renewLogin().catch((error) => {
      expect(error).toBeInstanceOf(SignInExpiredError);
      throw new PermanentError(`${error.message}. The first part is there`);
    });
  });
  expect(await ended()).toEqual({
    status: "failed",
    error: {
      kind: "permanent",
      message: "Connect it again. The first part is there",
    },
  });
  expect(refresh).toHaveBeenCalledOnce();
  expect(sent).toEqual(["first own old"]);
});

test("a renewal that fails for now is no doubt about what was sent, and can be tried again", async () => {
  const failures = [
    new NoAnswerError("The app did not answer in time"),
    new Error("The database is away"),
  ];
  const seen: string[] = [];
  const { ended, refresh } = await start(async ({ halfway }) => {
    for (const failure of failures) refresh.mockRejectedValueOnce(failure);
    for (const _ of failures) {
      await halfway
        .renewLogin()
        .catch(({ name, message }) => seen.push(`${name}: ${message}`));
    }
    await halfway.renewLogin();
  });
  expect((await ended()).status).toBe("succeeded");
  expect(seen).toEqual([
    "TemporaryError: The app did not answer in time",
    "TemporaryError: The database is away",
  ]);
  expect(refresh).toHaveBeenCalledTimes(3);
});

test("a step that is over cannot renew any more", async () => {
  let late: unknown;
  let tools: NodeTools | undefined;
  const { ended, refresh } = await start(async (given) => {
    tools = given;
  });
  expect((await ended()).status).toBe("succeeded");
  await tools?.halfway.renewLogin().catch((error) => {
    late = error;
  });
  expect(late).toBeInstanceOf(Error);
  expect(refresh).not.toHaveBeenCalled();
});

test("a wait lasts as long as it should", async () => {
  let waited = 0;
  let answer: boolean | undefined;
  const { ended } = await start(async ({ halfway }) => {
    const before = performance.now();
    answer = await halfway.wait(150);
    waited = performance.now() - before;
  });
  expect((await ended()).status).toBe("succeeded");
  expect(answer).toBe(true);
  expect(waited).toBeGreaterThan(145);
});

test("a worker that stops ends the wait, and what the step says is saved", async () => {
  let isWaiting = false;
  const { id, worker, ended, sent } = await start(async ({ halfway }) => {
    isWaiting = true;
    if (!(await halfway.wait(60_000))) {
      throw new PermanentError("The first part is there");
    }
  });
  await until(() => isWaiting);
  const before = performance.now();
  worker.stop();
  await worker.finished;
  expect(performance.now() - before).toBeLessThan(5_000);
  // Nobody has to say what became of it.
  expect((await t.run(id)).inFlight).toBeNull();
  expect(sent).toEqual(["first own old"]);

  const next = t.worker();
  onTestFinished(async () => {
    next.stop();
    await next.finished;
  });
  expect(await ended()).toEqual({
    status: "failed",
    error: { kind: "permanent", message: "The first part is there" },
  });
});

test("a run whose time is up ends the wait, and the step goes no further", async () => {
  let after: unknown = "still waiting";
  const { ended, sent, refresh } = await start(
    async ({ halfway }) => {
      try {
        after = await halfway.wait(60_000);
      } catch (error) {
        // A node that goes on all the same reaches nothing.
        after = await halfway.renewLogin().catch(({ message }) => message);
        throw error;
      }
    },
    { settings: { activeMsPerRun: 300 } },
  );
  expect(await ended()).toMatchObject({
    status: "failed",
    error: { kind: "unknown" },
  });
  await pause(50);
  expect(after).not.toBe("still waiting");
  expect(after).not.toHaveProperty("secrets");
  expect(refresh).not.toHaveBeenCalled();
  expect(sent).toEqual(["first own old"]);
});
