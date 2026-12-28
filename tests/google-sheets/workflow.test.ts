import { triggerStore } from "@z8x/adapters/postgres";
import type { Adapters } from "@z8x/core/contracts";
import { nodes } from "@z8x/nodes";
import { beforeAll, beforeEach, expect, onTestFinished, test } from "vitest";
import { engineTest, pause } from "../engine/setup";
import {
  eventually,
  lookNow,
  makeWorkspace,
  publish,
  runsOf,
  type Step,
  startLoop,
} from "../trigger-setup";
import { FakeGoogle } from "./fake-google";
import { RESOURCE, SHEET } from "./setup";

const t = engineTest();
beforeAll(t.findUrl);
beforeEach(async () => {
  await t.database().trigger.deleteMany();
  await t.database().check.deleteMany();
});

/** Both loops of the worker, with real nodes and a stand-in for Google. */
async function start() {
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
    ...t.adapters(),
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
        JSON.stringify({ access_token: "token" }),
      )),
    },
  });
  const on = (type: string, settings: object = {}): Step => ({
    type: `google-sheets-${type}`,
    connectionId,
    settings: { spreadsheetId: SHEET, sheetId: "0", ...settings },
  });
  startLoop(t.database(), nodes, adapters);
  const worker = t.worker({ adapters, nodes });
  onTestFinished(async () => {
    worker.stop();
    await worker.finished;
  });
  return {
    google,
    on,
    rows: google.tab(SHEET).rows,
    publish: (steps: Record<string, Step>) =>
      publish(t.database(), { workspaceId }, steps, {
        nodes,
        lines: Object.keys(steps)
          .slice(1)
          .map((to, index) => {
            const [from = "", { type } = { type: "" }] =
              Object.entries(steps)[index] ?? [];
            return type === "google-sheets-update"
              ? { from, to, branch: "updated" }
              : { from, to };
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
      rowNumber: "@<lead.rowNumber>@",
      conditions: [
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

test("a workflow that deletes rows from the tab that starts it runs once for each that a person deletes", async () => {
  const { on, publish, look, rows } = await start();
  rows.push(["Tara", "New"], ["Udo", "Old"], ["Mina", "Old"]);
  const scope = await publish({
    gone: on("trigger", { on: "deleted" }),
    tidy: on("delete", {
      conditions: [{ column: "Status", operator: "equals", compareTo: "Old" }],
      ifSeveral: "all",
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
