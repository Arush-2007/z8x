import net from "node:net";
import type { Page } from "@playwright/test";
import type { Database } from "@z8x/adapters/postgres";
import type { HttpRequest } from "@z8x/core/contracts";
import { NoAnswerError, SignInExpiredError } from "@z8x/core/node-format";
import { numberIn, orders, post, publishReal } from "../real-workflow";
import { addRun, startWorker } from "./runs";
import { address } from "./settings";
import { expect, test, workspaceOf } from "./setup";

// One after another, because they share a worker.
test.describe.configure({ mode: "default" });

const pause = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

const sent: Record<string, number[]> = { doubt: [], after: [] };
let isSignedIn = false;
let mayAnswer = Promise.withResolvers<void>();
const note = (name: string, request: HttpRequest) =>
  sent[name]?.push(numberIn(request));

let stopWorker = async () => {};
test.beforeAll(async ({ database }) => {
  stopWorker = startWorker(database, {
    async slow() {
      await pause(120);
      return {};
    },
    async held() {
      await mayAnswer.promise;
      return {};
    },
    async doubt(request) {
      const isFirst = !sent.doubt?.includes(numberIn(request));
      note("doubt", request);
      if (isFirst && numberIn(request) > 1) {
        throw new NoAnswerError("The app did not answer");
      }
      return {};
    },
    async after(request) {
      note("after", request);
      return {};
    },
    async bank() {
      if (!isSignedIn) throw new SignInExpiredError("Sign in again");
      return {};
    },
  });
});
test.afterAll(async () => {
  // After a test that failed, a step might wait for ever.
  mayAnswer.resolve();
  await stopWorker();
});

/** A workflow of this many steps that each take a moment. */
async function longRun(database: Database, workspaceId: string, steps: number) {
  const names = Array.from({ length: steps }, (_, at) => `s${at + 1}`);
  const workflow = await publishReal(
    database,
    workspaceId,
    names.map((id) => {
      const [, type, settings] = post("slow");
      return [id, type, settings];
    }),
    names.map((id, at) => `${at === 0 ? "order" : names[at - 1]} > ${id}`),
  );
  return { ...workflow, last: `Step_s${steps}` };
}

const step = (page: Page, name: string) =>
  page.getByRole("listitem", { name, exact: true });
const status = (page: Page, name: string) =>
  page.getByRole("heading", { name, exact: true });

test("a run of 60 steps is watched live, by two people on one connection", async ({
  signedIn,
  database,
}) => {
  const page = await signedIn("live");
  const workflow = await longRun(
    database,
    await workspaceOf(database, "live"),
    60,
  );
  const id = await addRun(database, workflow, orders(1));
  await page.goto(`/executions/${id}`);
  const second = await page.context().newPage();
  await second.goto(`/executions/${id}`);

  const seen: number[] = [];
  const steps = page.getByRole("listitem", { name: /^Step_/ });
  while (!(await status(page, "Success").isVisible())) {
    const now = await steps.count();
    if (now !== seen.at(-1)) seen.push(now);
    await pause(50);
    if (seen.length === 3) await expect(status(page, "Running")).toBeVisible();
  }
  // It grew bit by bit, and never went back.
  expect(seen.length).toBeGreaterThan(4);
  expect(seen).toEqual(seen.toSorted((a, b) => a - b));
  await expect(steps).toHaveCount(60);
  await expect(step(page, workflow.last)).toBeVisible();
  await expect(status(second, "Success")).toBeVisible();
  await expect(
    page.getByRole("button", { name: "Stop", exact: true }),
  ).toHaveCount(0);

  const [listeners] = await database.$queryRaw<{ count: number }[]>`
    SELECT count(*)::int AS count FROM pg_stat_activity
    WHERE datname = current_database() AND query ILIKE '%LISTEN z8x_run%'
      AND query NOT ILIKE '%pg_stat_activity%'`;
  expect(listeners?.count).toBe(1);
});

test("a connection that drops in the middle comes back by itself", async ({
  signedIn,
  database,
}) => {
  const page = await signedIn("cut");
  const workflow = await longRun(
    database,
    await workspaceOf(database, "cut"),
    50,
  );
  const line = await cable();
  let connections = 0;
  page.on("request", (request) => {
    if (request.url().endsWith("/live")) connections += 1;
  });
  const id = await addRun(database, workflow, orders(1));
  await page.goto(`${line.address}/executions/${id}`);
  await expect(step(page, "Step_s5")).toBeVisible();
  line.cut();
  // The listener of the web app loses its connection as well.
  await database.$queryRaw`
    SELECT count(pg_terminate_backend(pid))::int FROM pg_stat_activity
    WHERE datname = current_database() AND query ILIKE '%LISTEN z8x_run%'
      AND pid <> pg_backend_pid()`;
  await expect(status(page, "Success")).toBeVisible({ timeout: 20_000 });
  await expect(step(page, workflow.last)).toBeVisible();
  expect(connections).toBe(2);
  line.close();
});

/** Another way to the web app, which can be cut. */
async function cable() {
  const sockets = new Set<net.Socket>();
  const server = net.createServer((near) => {
    const far = net.connect(Number(new URL(address).port), "localhost");
    for (const socket of [near, far]) {
      sockets.add(socket);
      socket.on("error", () => {});
      socket.on("close", () => {
        near.destroy();
        far.destroy();
        sockets.delete(socket);
      });
    }
    near.pipe(far).pipe(near);
  });
  await new Promise<void>((resolve) => server.listen(0, resolve));
  const { port } = server.address() as net.AddressInfo;
  const cut = () => {
    for (const socket of sockets) socket.destroy();
  };
  return {
    address: `http://localhost:${port}`,
    cut,
    close() {
      server.close();
      cut();
    },
  };
}

test("a run that is over before the page opens needs no live connection", async ({
  signedIn,
  database,
}) => {
  const page = await signedIn("ended");
  const workflow = await publishReal(
    database,
    await workspaceOf(database, "ended"),
    [post("after")],
    ["order > after"],
  );
  const id = await addRun(database, workflow, orders(3));
  const endOf = (runId: string) =>
    expect
      .poll(
        async () =>
          (await database.run.findUnique({ where: { id: runId } }))?.status,
      )
      .toBe("succeeded");
  await endOf(id);
  // Whoever asks all the same gets the end of it, and then the end of the stream.
  const answer = await page.request.get(`/executions/${id}/live`);
  expect(answer.headers()["content-type"]).toContain("text/event-stream");
  const text = await answer.text();
  expect(text.match(/^data: /gm)).toHaveLength(1);
  expect(text).toContain('"isOver":true');

  const live: string[] = [];
  page.on("request", (request) => {
    if (request.url().endsWith("/live")) live.push(request.url());
  });
  await page.goto(`/executions/${id}`);
  await expect(status(page, "Success")).toBeVisible();
  const row = step(page, "Step_after");
  await row.getByRole("button", { name: "Show input / output" }).click();
  await expect(row.getByText("3 items")).toHaveCount(2);
  await expect(row.getByText("Status code")).toBeVisible();
  await row.getByRole("button", { name: "Raw" }).last().click();
  await expect(row.getByText('"status": 200')).toBeVisible();
  expect(live).toEqual([]);

  await page.getByRole("button", { name: "Re-run" }).click();
  await expect(page.getByText("Re-run started")).toBeVisible();
  await page.getByRole("button", { name: "Open" }).click();
  await expect(page).not.toHaveURL(new RegExp(id));
  await expect(status(page, "Success")).toBeVisible();
  expect(await database.run.count({ where: workflowOf(workflow) })).toBe(2);
});

const workflowOf = ({ workflowId }: { workflowId: string }) => ({ workflowId });

test("a person says what became of each item that is in doubt", async ({
  signedIn,
  database,
}) => {
  const page = await signedIn("doubt");
  const workflow = await publishReal(
    database,
    await workspaceOf(database, "doubt"),
    [post("doubt"), post("after")],
    ["order > doubt", "doubt > after"],
  );
  sent.after = [];
  const id = await addRun(database, workflow, orders(4));
  await page.goto(`/executions/${id}`);
  await expect(status(page, "Paused")).toBeVisible();
  await expect(page.getByText("whether 3 items arrived")).toBeVisible();

  const item = (at: number) => page.getByRole("group", { name: `Item ${at}` });
  await expect(item(2).getByText("The app did not answer")).toBeVisible();
  await item(2).getByRole("button", { name: "It arrived" }).click();
  await expect(item(2)).toHaveCount(0);
  await item(3).getByRole("button", { name: "Send again" }).click();
  await expect(item(3)).toHaveCount(0);
  await expect(page.getByText("whether one item arrived")).toBeVisible();
  await expect(status(page, "Paused")).toBeVisible();
  await item(4)
    .getByRole("button", { name: /go on without it$/ })
    .click();

  await expect(status(page, "Done with errors")).toBeVisible();
  expect(sent.doubt?.toSorted()).toEqual([1, 2, 3, 3, 4]);
  expect(sent.after?.toSorted()).toEqual([1, 2, 3]);
  await expect(
    step(page, "Step_doubt").getByText(/did not arrive/),
  ).toBeVisible();
});

test("a run whose sign-in expired says where to go, and tries again", async ({
  signedIn,
  database,
}) => {
  const page = await signedIn("expired");
  const workflow = await publishReal(
    database,
    await workspaceOf(database, "expired"),
    [post("bank")],
    ["order > bank"],
  );
  const id = await addRun(database, workflow, orders(1));
  await page.goto(`/executions/${id}`);
  await expect(status(page, "Paused")).toBeVisible();
  await expect(
    page.getByRole("main").getByRole("link", { name: "Credentials" }),
  ).toHaveAttribute("href", "/credentials");
  isSignedIn = true;
  await page.getByRole("button", { name: "Try again" }).click();
  await expect(status(page, "Success")).toBeVisible();
});

test("Stop ends a run after the step it is working on", async ({
  signedIn,
  database,
}) => {
  const page = await signedIn("stop");
  mayAnswer = Promise.withResolvers();
  const workflow = await publishReal(
    database,
    await workspaceOf(database, "stop"),
    [post("held"), post("after")],
    ["order > held", "held > after"],
  );
  const id = await addRun(database, workflow, orders(1));
  await page.goto(`/executions/${id}`);
  await expect(status(page, "Running")).toBeVisible();
  await expect(step(page, "Step_held")).toBeVisible();
  await page.getByRole("button", { name: "Stop", exact: true }).click();
  await expect(page.getByRole("button", { name: "Stopping…" })).toBeDisabled();
  mayAnswer.resolve();
  await expect(status(page, "Stopped")).toBeVisible();
  await expect(page.getByText("Skipped (1)")).toBeVisible();
});

test("the list follows a run, and the latest run of a workflow has a stream", async ({
  signedIn,
  database,
}) => {
  const page = await signedIn("leela");
  mayAnswer = Promise.withResolvers();
  const workflow = await publishReal(
    database,
    await workspaceOf(database, "leela"),
    [post("held")],
    ["order > held"],
  );
  await page.goto("/executions");
  await expect(page.getByText("You haven't created any")).toBeVisible();
  // As the canvas does.
  await page.evaluate((id) => {
    const seen: unknown[] = [];
    Object.assign(globalThis, { seen });
    new EventSource(`/workflows/${id}/live`).onmessage = ({ data }) =>
      seen.push(JSON.parse(data)?.states ?? null);
  }, workflow.workflowId);
  const seen = () =>
    page.evaluate(() => (globalThis as unknown as { seen: unknown[] }).seen);
  await expect.poll(seen).toEqual([null]);

  await addRun(database, workflow, orders(1));
  await expect
    .poll(async () => (await seen()).at(-1))
    .toEqual({
      order: "success",
      held: "loading",
    });
  const list = page.getByRole("list", { name: "Executions" });
  await expect(list.getByText("Running")).toBeVisible();
  mayAnswer.resolve();
  await expect
    .poll(async () => (await seen()).at(-1))
    .toEqual({
      order: "success",
      held: "success",
    });
  await expect(list.getByText("Success")).toBeVisible();
});
