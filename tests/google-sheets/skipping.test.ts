import type { Adapters } from "@z8x/core/contracts";
import { nodes } from "@z8x/nodes";
import { beforeAll, expect, onTestFinished, test } from "vitest";
import { engineTest } from "../engine/setup";
import { makeWorkspace, publish, type Step } from "../trigger-setup";
import { FakeGoogle } from "./fake-google";
import { SHEET } from "./setup";

const t = engineTest();
beforeAll(t.findUrl);

const TRIES = "Failed tries";
const tries = `@<pages.row.${TRIES}>@`;

/** Reads the pages in a sheet, and counts there how often each one failed. */
async function start(isDead: (page: string) => boolean) {
  const google = new FakeGoogle({
    [SHEET]: [
      {
        rows: [
          ["Company", TRIES],
          ["works", ""],
          ["gone", ""],
        ],
      },
    ],
  });
  const asked: string[] = [];
  const mails: string[] = [];
  const http: Adapters["http"] = {
    async send(request) {
      const { hostname } = new URL(request.url);
      if (hostname === "sheets.googleapis.com") return google.send(request);
      if (hostname === "gmail.googleapis.com") {
        const { raw } = request.body as { raw: string };
        mails.push(Buffer.from(raw, "base64url").toString());
        return { status: 200, headers: {}, body: { id: "1" } };
      }
      asked.push(hostname);
      return { status: isDead(hostname) ? 404 : 200, headers: {}, body: "" };
    },
  };
  const adapters = { ...t.adapters(), http };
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
  const sheet = (action: string, settings: object = {}): Step => ({
    type: "google-sheets",
    connectionId,
    settings: { action, spreadsheetId: SHEET, sheetId: "0", ...settings },
  });
  const write = (value: string) =>
    sheet("update", {
      updateConditions: [
        {
          column: "Company",
          operator: "equals",
          compareTo: "@<pages.row.Company>@",
        },
      ],
      values: { [TRIES]: value },
    });
  const ask = (value: string, operator: string, compareTo: string): Step => ({
    type: "condition",
    settings: { value, operator, compareTo },
  });
  const { versionId, ...scope } = await publish(
    t.database(),
    { workspaceId },
    {
      clock: { type: "schedule-trigger", settings: { cron: "0 * * * *" } },
      pages: sheet("find", { rows: "every" }),
      skip: ask(tries, "greater_than", "9"),
      page: {
        type: "http-request",
        settings: {
          method: "GET",
          url: "https://@<pages.row.Company>@",
          goOnIfFailed: true,
        },
      },
      hadFailed: ask(tries, "greater_than", "0"),
      forget: write("0"),
      count: {
        type: "calculator",
        settings: { formula: "tries + 1", values: { tries } },
      },
      note: write("@<count.result>@"),
      isLast: ask("@<count.result>@", "equals", "10"),
      mail: {
        type: "gmail-send",
        connectionId,
        settings: {
          to: ["asha@example.com"],
          subject: "Skipped: @<pages.row.Company>@",
          body: "Its page failed 10 times.",
        },
      },
    },
    {
      nodes,
      lines: [
        { from: "clock", to: "pages" },
        { from: "pages", to: "skip", branch: "found" },
        { from: "skip", to: "page", branch: "false" },
        { from: "page", to: "hadFailed", branch: "answered" },
        { from: "hadFailed", to: "forget", branch: "true" },
        { from: "page", to: "count", branch: "failed" },
        { from: "count", to: "note" },
        { from: "note", to: "isLast", branch: "updated" },
        { from: "isLast", to: "mail", branch: "true" },
      ],
    },
  );
  const worker = t.worker({ adapters, nodes });
  onTestFinished(async () => {
    worker.stop();
    await worker.finished;
  });
  return {
    asked,
    mails,
    triesOf: () => google.tab(SHEET).rows.map((row) => row[1]),
    async run() {
      const { id } = await t.database().run.create({
        data: {
          ...scope,
          workflowVersionId: versionId,
          startNode: "clock",
          triggerData: [{ time: new Date().toISOString() }],
        },
      });
      await t.settled([id]);
      expect((await t.run(id)).status).toBe("succeeded");
    },
  };
}

test("only the page that failed ten times is skipped, and its owner hears it once", async () => {
  const { asked, mails, triesOf, run } = await start((page) => page === "gone");
  for (let n = 1; n <= 12; n++) await run();
  expect(triesOf()).toEqual([TRIES, "", "10"]);
  expect(asked.filter((page) => page === "gone")).toHaveLength(10);
  expect(asked.filter((page) => page === "works")).toHaveLength(12);
  expect(mails).toHaveLength(1);
  expect(mails[0]).toContain("Skipped: gone");
});

test("a page that works again starts from zero", async () => {
  let isDead = true;
  const { mails, triesOf, run } = await start(
    (page) => page === "gone" && isDead,
  );
  await run();
  await run();
  expect(triesOf()).toEqual([TRIES, "", "2"]);
  isDead = false;
  await run();
  expect(triesOf()).toEqual([TRIES, "", "0"]);
  expect(mails).toEqual([]);
});
