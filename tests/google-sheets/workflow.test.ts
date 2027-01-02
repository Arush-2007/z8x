import { triggerStore } from "@z8x/adapters/postgres";
import type { Adapters } from "@z8x/core/contracts";
import { nodes } from "@z8x/nodes";
import {
  beforeAll,
  beforeEach,
  describe,
  expect,
  onTestFinished,
  test,
} from "vitest";
import { type Answer, engineTest, pause, until } from "../engine/setup";
import {
  eventually,
  lookNow,
  makeWorkspace,
  publish,
  runsOf,
  type Step,
  startLoop,
} from "../trigger-setup";
import { FakeGoogle, refusal } from "./fake-google";
import { RESOURCE, SHEET } from "./setup";

const t = engineTest();
beforeAll(t.findUrl);
beforeEach(async () => {
  await t.database().trigger.deleteMany();
  await t.database().check.deleteMany();
});

/**
 * Both loops of the worker, with real nodes and a stand-in for Google. `renew` is
 * what Google answers when it is asked for a new login.
 */
async function start(renew?: Answer) {
  const google = new FakeGoogle({
    [SHEET]: [
      {
        rows: [
          ["Name", "Status"],
          ["Asha", "New"],
        ],
      },
    ],
  });
  const adapters: Adapters = {
    ...t.adapters(renew, {
      env: { GOOGLE_CLIENT_ID: "id", GOOGLE_CLIENT_SECRET: "secret" },
    }),
    http: google,
    triggers: triggerStore(t.database()),
  };
  const workspaceId = await makeWorkspace(t.database());
  const { id: connectionId } = await t.database().connection.create({
    data: {
      workspaceId,
      app: "google",
      name: "Asha",
      ...(await adapters.keys.seal(
        workspaceId,
        JSON.stringify({ access_token: "token", refresh_token: "refresh" }),
      )),
    },
  });
  /** The trigger, or a step with one of the actions. */
  const on = (action: string, settings: object = {}): Step => ({
    type: action === "trigger" ? "google-sheets-trigger" : "google-sheets",
    connectionId,
    settings: {
      ...(action !== "trigger" && { action }),
      spreadsheetId: SHEET,
      sheetId: "0",
      ...settings,
    } as Step["settings"],
  });
  startLoop(t.database(), nodes, adapters);
  const worker = t.worker({ adapters, nodes });
  onTestFinished(async () => {
    worker.stop();
    await worker.finished;
  });
  return {
    google,
    worker,
    adapters,
    connectionId,
    on,
    rows: google.tab(SHEET).rows,
    publish: (steps: Record<string, Step>) =>
      publish(t.database(), { workspaceId }, steps, {
        nodes,
        lines: Object.keys(steps)
          .slice(1)
          .map((to, index) => {
            const [from = "", step] = Object.entries(steps)[index] ?? [];
            const { action } = step?.settings ?? {};
            const branch = { update: "updated", calculate: "calculated" }[
              String(action)
            ];
            return { from, to, ...(branch && { branch }) };
          }),
      }),
    look: () => lookNow(t.database(), RESOURCE),
  };
}

const finished = (scope: { workflowId: string }, count: number) =>
  eventually(async () => {
    const runs = await runsOf(t.database(), scope);
    expect(runs.map(({ status }) => status)).toEqual(
      Array.from({ length: count }, () => "succeeded"),
    );
    return runs;
  });

test("ten triggers of a spreadsheet make one check, one look and one read", async () => {
  const { google, on, publish, look } = await start();
  google.put(
    SHEET,
    ...Array.from({ length: 5 }, (_, sheetId) => ({
      sheetId,
      title: `Tab ${sheetId}`,
      rows: [["Name"], ["first"]],
    })),
  );
  const scopes = [];
  for (let n = 0; n < 10; n++) {
    scopes.push(await publish({ row: on("trigger", { sheetId: `${n % 5}` }) }));
  }
  expect(await t.database().check.count()).toBe(1);
  await look();
  google.taken();
  google.tab(SHEET, 2).rows.push(["second"]);
  await look();
  expect(google.taken()).toEqual(["read"]);
  const runs = await Promise.all(
    scopes.map((scope) => runsOf(t.database(), scope)),
  );
  expect(runs.map((all) => all.length)).toEqual([0, 0, 1, 0, 0, 0, 0, 1, 0, 0]);
});

test("a workflow that writes to the sheet that starts it runs once, also when the answer takes 3 seconds", async () => {
  const { google, on, publish, look, rows } = await start();
  const scope = await publish({
    lead: on("trigger"),
    call: on("update", {
      updateConditions: [
        { column: "Name", operator: "equals", compareTo: "@<lead.row.Name>@" },
      ],
      values: { Status: "Called" },
    }),
    log: on("add", { values: { Name: "@<lead.row.Name>@ again" } }),
  });
  await look();

  // Google has done it, and takes its time to say so.
  google.afterwards = ({ what }) =>
    what === "append" ? pause(3_000) : undefined;
  rows.push(["Tara", "New"]);
  await look();
  await eventually(async () => expect(rows).toHaveLength(4));
  expect(rows.slice(2)).toEqual([
    ["Tara", "Called"],
    ["Tara again", ""],
  ]);
  google.taken();
  // The new row is there, and nobody knows yet whose it is.
  await look();
  await finished(scope, 1);
  await look();
  await finished(scope, 1);
  expect(google.taken()).toEqual(["read", "read"]);

  // What a person writes still counts.
  rows.push(["Udo", "New"]);
  await look();
  await finished(scope, 2);
}, 30_000);

test("the rows that several items add are known as well", async () => {
  const { google, on, publish, look, rows } = await start();
  const scope = await publish({
    lead: on("trigger", { on: "added" }),
    copy: on("add", { values: { Name: "copy of @<lead.row.Name>@" } }),
  });
  await look();
  rows.push(...Array.from({ length: 25 }, (_, n) => [`lead ${n}`, ""]));
  await look();
  await finished(scope, 1);
  expect(rows).toHaveLength(2 + 25 + 25);
  // They go together.
  expect(google.taken().filter((what) => what === "append")).toHaveLength(1);
  await look();
  await finished(scope, 1);
});

test("the results of Calculate reach the next step, one for each car", async () => {
  const { google, on, publish, look } = await start();
  const bills = [
    ["CAR", "TOTAL AMOUNT"],
    ["RJ00AA0001", "5000"],
    ["RJ00AA0002", "3500"],
    ["RJ00AA0001", "2000"],
  ];
  google.put(
    SHEET,
    { sheetId: 0, title: "Start", rows: [["Name"]] },
    { sheetId: 1, title: "Bills", rows: bills },
    { sheetId: 2, title: "Totals", rows: [["Car", "Owed"]] },
  );
  const scope = await publish({
    row: on("trigger"),
    sum: on("calculate", {
      sheetId: "1",
      calculations: [{ how: "total", column: "TOTAL AMOUNT" }],
      eachOf: "CAR",
    }),
    add: on("add", {
      sheetId: "2",
      values: {
        Car: "@<sum.row.CAR>@",
        Owed: "@<sum.row.Total of TOTAL AMOUNT>@",
      },
    }),
  });
  await look();
  google.tab(SHEET).rows.push(["Go"]);
  await look();
  await finished(scope, 1);
  expect(google.tab(SHEET, 2).rows).toEqual([
    ["Car", "Owed"],
    ["RJ00AA0001", "7000"],
    ["RJ00AA0002", "3500"],
  ]);
});

test("a workflow that deletes rows from the tab that starts it runs once for each that a person deletes", async () => {
  const { on, publish, look, rows } = await start();
  rows.push(["Tara", "New"], ["Udo", "Old"], ["Mina", "Old"]);
  const scope = await publish({
    gone: on("trigger", { on: "deleted" }),
    tidy: on("delete", {
      deleteConditions: [
        { column: "Status", operator: "equals", compareTo: "Old" },
      ],
      ifSeveralToDelete: "all",
    }),
  });
  await look();
  rows.splice(1, 1);
  await look();
  await finished(scope, 1);
  expect(rows).toEqual([
    ["Name", "Status"],
    ["Tara", "New"],
  ]);
  // It deleted these two itself.
  await look();
  await finished(scope, 1);
  rows.splice(1, 1);
  await look();
  await finished(scope, 2);
}, 30_000);

describe("a row that is put in and not filled yet", () => {
  const underGroup = (sheetId: number) => ({
    sheetId: `${sheetId}`,
    position: "under-group",
    groupConditions: [
      { column: "Vehicle", operator: "equals", compareTo: "RJ01" },
    ],
    values: { Vehicle: "RJ01", Job: "@<lead.row.Name>@" },
  });
  const jobs = (sheetId: number) => ({
    sheetId,
    title: `Tab ${sheetId}`,
    rows: [
      ["Vehicle", "Job"],
      ["RJ01", "first"],
      ["RJ02", "second"],
    ],
  });
  /** Starts one run of a workflow that adds rows under a group of tab 1. */
  async function begin(renew: Answer, more: Record<string, object> = {}) {
    const all = await start(renew);
    const { google, on, publish, look, rows } = all;
    google.put(SHEET, google.tab(SHEET), jobs(1));
    const scope = await publish({
      lead: on("trigger"),
      job: on("add", underGroup(1)),
      ...Object.fromEntries(
        Object.entries(more).map(([id, settings]) => [id, on("add", settings)]),
      ),
    });
    await look();
    google.taken();
    return {
      ...all,
      /** The rows of tab 1 that stand below the first one of the group. */
      added: () => google.tab(SHEET, 1).rows.slice(2, -1),
      startRun: () => {
        rows.push(["Tara", "New"]);
        return look();
      },
      ended: () =>
        eventually(async () => {
          const [run] = await runsOf(t.database(), scope);
          expect(run?.status).not.toMatch(/queued|running/);
          return { run, steps: await t.steps(run?.id ?? "") };
        }),
    };
  }
  /** Google ends the login once it has put in the empty row. */
  const endLogin = (google: FakeGoogle) => {
    google.afterwards = ({ what }) => {
      if (what === "insert") google.token = "new token";
    };
  };

  test("is filled with a renewed login, which the next step uses as well", async () => {
    let renewals = 0;
    const { google, added, startRun, ended, adapters, connectionId } =
      await begin(
        ({ url, body }) => {
          renewals += 1;
          expect(url).toBe("https://oauth2.googleapis.com/token");
          expect(String(body)).toContain("refresh_token=refresh");
          return { body: { access_token: "new token" } };
        },
        { note: { values: { Name: "@<job.row.Job>@ again" } } },
      );
    endLogin(google);
    await startRun();
    const { run } = await ended();
    expect(run?.status).toBe("succeeded");
    expect(added()).toEqual([["RJ01", "Tara"]]);
    expect(google.tab(SHEET).rows.at(-1)?.[0]).toBe("Tara again");
    expect(renewals).toBe(1);
    expect(google.taken()).toEqual([
      "read",
      ...["read", "insert", "update"],
      ...["read", "update"],
      ...["table", "read", "append"],
    ]);
    // It is saved, so the next run begins with it.
    const { workspaceId, ...saved } = await t
      .database()
      .connection.findUniqueOrThrow({
        where: { id: connectionId },
      });
    expect(saved.refusedAt).toBeNull();
    expect(
      await adapters.keys.open(workspaceId, {
        encryptedData: saved.encryptedData,
        lockedKey: saved.lockedKey,
        masterKeyVersion: saved.masterKeyVersion,
      }),
    ).toContain("new token");
  });

  test("is named when Google refuses to renew the login, and not put in again", async () => {
    const { google, added, startRun, ended, connectionId } = await begin(
      () => ({ status: 400, body: { error: "invalid_grant" } }),
    );
    endLogin(google);
    await startRun();
    const { run, steps } = await ended();
    expect(run?.status).toBe("failed");
    expect(steps.find(({ nodeId }) => nodeId === "job")?.error).toMatchObject({
      kind: "permanent",
      message:
        "Google no longer accepts this login. Connect it again in Credentials. This step has already put in row 3, and it is still empty. Delete it, and run the step again",
    });
    expect(added()).toEqual([[]]);
    expect(google.taken().filter((what) => what === "insert")).toHaveLength(1);
    // The Credentials page says so too.
    const { refusedAt } = await t
      .database()
      .connection.findUniqueOrThrow({ where: { id: connectionId } });
    expect(refusedAt).not.toBeNull();
  });

  test("is named when the worker stops while the step waits", async () => {
    const { google, added, startRun, ended, worker, adapters } = await begin(
      () => undefined,
    );
    let isWaiting = false;
    google.intercept = ({ what }) => {
      if (what !== "update") return undefined;
      isWaiting = true;
      // It would wait for 30 seconds.
      return refusal(403, "Slow down", "rateLimitExceeded");
    };
    await startRun();
    await until(() => isWaiting);
    const before = performance.now();
    worker.stop();
    await worker.finished;
    // Docker gives the worker a minute.
    expect(performance.now() - before).toBeLessThan(5_000);

    google.intercept = () => undefined;
    const next = t.worker({ adapters, nodes });
    onTestFinished(async () => {
      next.stop();
      await next.finished;
    });
    const { run, steps } = await ended();
    expect(run?.status).toBe("failed");
    expect(steps.find(({ nodeId }) => nodeId === "job")?.error).toMatchObject({
      kind: "permanent",
      message:
        "The worker stopped while this step waited for Google. This step has already put in row 3, and it is still empty. Delete it, and run the step again",
    });
    expect(added()).toEqual([[]]);
    expect(google.taken().filter((what) => what === "insert")).toHaveLength(1);
  });
});
