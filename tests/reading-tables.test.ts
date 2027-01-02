import {
  askTable,
  type Database,
  deleteLogin,
  saveLogin,
  takeTableAnswer,
} from "@z8x/adapters/postgres";
import { postgresTableStore } from "@z8x/adapters/postgres/tables";
import type { HttpResponse, Json, TableAnswer } from "@z8x/core/contracts";
import { limits } from "@z8x/core/limits";
import {
  BusyError,
  NoAnswerError,
  SignInExpiredError,
} from "@z8x/core/node-format";
import { startTableLoop } from "@z8x/core/tables";
import { nodes } from "@z8x/nodes";
import { afterEach, beforeAll, expect, onTestFinished, test, vi } from "vitest";
import { engineTest, pause, until } from "./engine/setup";
import { FakeForms, FORM } from "./google-forms/fake-forms";
import { FakeGoogle, refusal } from "./google-sheets/fake-google";

const t = engineTest();
beforeAll(t.findUrl);
const db = (): Database => t.database();
afterEach(() => vi.restoreAllMocks());

const FILE = "1AbCdEfGhIjKlMnOpQrStUvWxYz0123456789-_AbCdE";
const asha = { id: "asha", name: "asha@example.test" };
const env = { GOOGLE_CLIENT_ID: "us", GOOGLE_CLIENT_SECRET: "our-secret" };

const answered = (status: number, body: Json): HttpResponse => ({
  status,
  headers: {},
  body,
});

const newGoogle = () => {
  const google = new FakeGoogle({
    [FILE]: [
      { sheetId: 0, title: "Leads", rows: [["Name", "", "Name"], ["Asha"]] },
      { sheetId: 7, title: "Old", rows: [["No."]] },
      { sheetId: 9, title: "Chart", sheetType: "OBJECT" },
    ],
  });
  google.names.set(FILE, "Leads 2026");
  return google;
};
const tabs = [
  { id: "0", name: "Leads" },
  { id: "7", name: "Old" },
];

async function login(workspaceId: string, token = "good") {
  const secrets = { access_token: token, refresh_token: "again" };
  const { id } = await saveLogin(db(), {
    workspaceId,
    app: "google",
    name: asha.name,
    account: asha,
    scopes: ["https://www.googleapis.com/auth/drive.file"],
    sealed: await t.adapters().keys.seal("", JSON.stringify(secrets)),
  });
  return id;
}

/** A worker for whom Google is this. A login with the token `old` has expired. */
function startWorker(
  google: Pick<FakeGoogle, "send">,
  renewed: string | null = "good",
) {
  const used: string[] = [];
  const adapters = {
    ...t.adapters(
      async (request) => {
        if (request.url.startsWith("https://oauth2.googleapis.com/token")) {
          return renewed === null
            ? answered(400, { error: "invalid_grant" })
            : answered(200, { access_token: renewed, expires_in: 3600 });
        }
        const token = request.headers?.Authorization ?? "";
        used.push(token);
        // The web client turns Google's 401 into this.
        if (token === "Bearer old") throw new SignInExpiredError("Expired");
        return google.send(request);
      },
      { env },
    ),
    tables: postgresTableStore(db()),
  };
  const loop = startTableLoop({ adapters, nodes });
  onTestFinished(async () => {
    loop.stop();
    await loop.finished;
  });
  return used;
}

const question = (
  workspaceId: string,
  connectionId: string,
  tab: string | null = "0",
  headingRow = 1,
) => ({
  workspaceId,
  connectionId,
  app: "google",
  type: "google-sheets",
  version: 1,
  file: FILE,
  tab,
  headingRow,
});

async function ask(
  workspaceId: string,
  connectionId: string,
  tab?: string | null,
  headingRow?: number,
) {
  const asked = await askTable(
    db(),
    question(workspaceId, connectionId, tab, headingRow),
  );
  if (typeof asked === "string") throw new Error(asked);
  let answer: TableAnswer | null = null;
  await until(async () => {
    answer = await takeTableAnswer(db(), workspaceId, asked.id);
    return answer !== null;
  });
  return answer;
}

test("the saved login reads the tabs and the columns of one", async () => {
  startWorker(newGoogle());
  const workspaceId = await t.workspace();
  const connectionId = await login(workspaceId);
  const columns = ["Name", "Column B", "Name (2)"];
  expect(await ask(workspaceId, connectionId)).toEqual({
    name: "Leads 2026",
    tabs,
    tab: { id: "0", name: "Leads", columns },
  });
  // Before a person has chosen one, and after somebody deleted it.
  const none = { name: "Leads 2026", tabs, tab: null };
  expect(await ask(workspaceId, connectionId, null)).toEqual(none);
  expect(await ask(workspaceId, connectionId, "12")).toEqual(none);
  expect(await db().askedTable.count({ where: { workspaceId } })).toBe(0);
});

test("the saved login reads the questions of a form", async () => {
  startWorker(
    new FakeForms(
      { title: "About you" },
      { title: "Name", id: "1a" },
      { title: "City", id: "2b" },
    ),
  );
  const workspaceId = await t.workspace();
  const asked = await askTable(db(), {
    ...question(workspaceId, await login(workspaceId), null),
    type: "google-form",
    version: 2,
    file: FORM,
  });
  if (typeof asked === "string") throw new Error(asked);
  await until(async () => {
    const answer = await takeTableAnswer(db(), workspaceId, asked.id);
    if (answer === null) return false;
    expect(answer).toEqual({
      name: "Test drive",
      questions: [
        { id: "1a", title: "Name" },
        { id: "2b", title: "City" },
      ],
    });
    return true;
  });
});

test("the only tab is chosen by itself", async () => {
  const google = newGoogle();
  google.put(FILE, { sheetId: 3, title: "All", rows: [["No."]] });
  startWorker(google);
  const workspaceId = await t.workspace();
  expect(await ask(workspaceId, await login(workspaceId), null)).toMatchObject({
    tab: { id: "3", name: "All", columns: ["No."] },
  });
});

test("the columns are in the row that is said to name them", async () => {
  const google = newGoogle();
  google.put(FILE, {
    title: "Leads",
    rows: [["Leads of the year"], [], ["No.", "City"], ["1", "Pune"]],
    rowCount: 50,
  });
  startWorker(google);
  const workspaceId = await t.workspace();
  const connectionId = await login(workspaceId);
  const columnsIn = async (row: number) => {
    const answer = await ask(workspaceId, connectionId, "0", row);
    return answer && "tab" in Object(answer)
      ? Object(answer).tab.columns
      : answer;
  };
  expect(await columnsIn(3)).toEqual(["No.", "City"]);
  // The tab has 50 rows. A step says the same when it runs.
  expect(await columnsIn(60)).toEqual([]);
  for (const row of [0, -1, 101]) {
    expect(await columnsIn(row)).toEqual({
      problem: expect.stringMatching(/row/),
    });
  }
});

test("a login that has expired is renewed, and nobody notices", async () => {
  const used = startWorker(newGoogle());
  const workspaceId = await t.workspace();
  const connectionId = await login(workspaceId, "old");
  expect(await ask(workspaceId, connectionId)).toMatchObject({ tabs });
  expect(new Set(used)).toEqual(new Set(["Bearer old", "Bearer good"]));
  // The new one is saved.
  used.length = 0;
  await ask(workspaceId, connectionId);
  expect(new Set(used)).toEqual(new Set(["Bearer good"]));
});

test("each way of failing says what to do", async () => {
  const google = newGoogle();
  startWorker(google, null);
  const workspaceId = await t.workspace();
  const connectionId = await login(workspaceId);
  const problemFor = async (status: number) => {
    google.intercept = () => refusal(status, "No");
    return ask(workspaceId, connectionId);
  };
  const cannotOpen = {
    problem: expect.stringMatching(/^This account cannot open the spreadsheet/),
  };
  expect(await problemFor(403)).toEqual(cannotOpen);
  expect(await problemFor(404)).toEqual(cannotOpen);
  expect(await problemFor(503)).toEqual({
    problem: "Google could not be reached. Try again.",
  });
  google.intercept = () => {
    throw new BusyError("Slow down", 1_000);
  };
  expect(await ask(workspaceId, connectionId)).toEqual({
    problem: "Google is busy. Try again in a minute.",
  });

  // Somebody took the permission back at Google.
  const refused = await login(await t.workspace(), "old");
  const { workspaceId: place } = await db().connection.findUniqueOrThrow({
    where: { id: refused },
  });
  expect(await ask(place, refused)).toEqual({
    problem: expect.stringMatching(/again/),
  });
  expect(
    await db().connection.findUniqueOrThrow({ where: { id: refused } }),
  ).toMatchObject({ refusedAt: expect.any(Date) });
});

test("nothing is asked at the app any more once the person has an answer", async () => {
  const { secondsPerTable } = limits;
  Object.assign(limits, { secondsPerTable: 1 });
  onTestFinished(() => void Object.assign(limits, { secondsPerTable }));
  const google = newGoogle();
  let underWay = 0;
  // An app that never answers. The web client gives up after this time.
  google.intercept = async ({ request: { timeoutMs } }) => {
    underWay++;
    await pause(timeoutMs ?? limits.secondsPerWebRequest * 1_000);
    underWay--;
    throw new NoAnswerError("Too slow");
  };
  startWorker(google);
  const workspaceId = await t.workspace();
  expect(await ask(workspaceId, await login(workspaceId))).toEqual({
    problem: "Google could not be reached. Try again.",
  });
  await pause(200);
  expect(underWay).toBe(0);
});

test("no workspace reads with the login of another, or its answers", async () => {
  const [ours, theirs] = [await t.workspace(), await t.workspace()];
  const theirLogin = await login(theirs);
  expect(await askTable(db(), question(ours, theirLogin))).toBe("no-login");
  expect(await askTable(db(), question(ours, "../1"))).toBe("no-login");
  expect(
    await askTable(db(), { ...question(theirs, theirLogin), app: "slack" }),
  ).toBe("no-login");

  const asked = await askTable(db(), question(theirs, theirLogin));
  if (typeof asked === "string") throw new Error(asked);
  const store = postgresTableStore(db());
  const [taken] = await store.take(1);
  expect(taken).toMatchObject({ id: asked.id, workspaceId: theirs });
  // Taken once, so two workers never read the same.
  expect(await store.take(1)).toEqual([]);
  if (!taken) return;
  const answer = { problem: "Theirs" };
  await store.answer({ ...taken, workspaceId: ours }, { problem: "Ours" });
  expect(await takeTableAnswer(db(), theirs, asked.id)).toBeNull();
  await store.answer(taken, answer);
  expect(await takeTableAnswer(db(), ours, asked.id)).toBeNull();
  expect(await takeTableAnswer(db(), theirs, asked.id)).toEqual(answer);
  // It is given once.
  expect(await takeTableAnswer(db(), theirs, asked.id)).toBeNull();
});

test("a workspace waits for a few at once, and what nobody took is removed", async () => {
  const workspaceId = await t.workspace();
  const connectionId = await login(workspaceId);
  const askOnce = () => askTable(db(), question(workspaceId, connectionId));
  for (let n = 0; n < limits.tablesAskedAtOncePerWorkspace; n++) {
    expect(await askOnce()).toEqual({ id: expect.any(String) });
  }
  expect(await askOnce()).toBe("too-many");

  await db().askedTable.updateMany({
    where: { workspaceId },
    data: { createdAt: new Date(Date.now() - 61_000) },
  });
  // Nobody waits for the old ones any more, so no worker takes them.
  expect(await postgresTableStore(db()).take(100)).toEqual([]);
  expect(await askOnce()).toEqual({ id: expect.any(String) });
  expect(await db().askedTable.count({ where: { workspaceId } })).toBe(1);

  // Asked at the same moment, there is still room for no more than that.
  await db().askedTable.deleteMany({ where: { workspaceId } });
  const atOnce = await Promise.all(
    Array.from({ length: 3 * limits.tablesAskedAtOncePerWorkspace }, askOnce),
  );
  expect(atOnce.filter((asked) => asked !== "too-many")).toHaveLength(
    limits.tablesAskedAtOncePerWorkspace,
  );

  await deleteLogin(db(), { workspaceId, connectionId });
  expect(await db().askedTable.count({ where: { workspaceId } })).toBe(0);
});
