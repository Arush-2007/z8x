import { spawn } from "node:child_process";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { localFileStore } from "@z8x/adapters/local";
import { deleteCustomer, findWorkspaces } from "@z8x/adapters/postgres/owner";
import { beforeAll, expect, onTestFinished, test } from "vitest";
import { engineTest, sentNumber, until } from "./engine/setup";

const t = engineTest();
beforeAll(t.findUrl);
const db = () => t.database();

const folder = mkdtempSync(join(tmpdir(), "z8x-files-"));
const files = localFileStore(folder);
const file = {
  contentType: "application/json",
  data: new TextEncoder().encode("[]"),
};

const n = (step: string) => ({ n: `@<${step}.n>@` });

/** A customer with something in every table, and with a file. */
async function customer(email: string) {
  const workspaceId = await t.workspace();
  const userId = crypto.randomUUID();
  await db().workspace.update({
    where: { id: workspaceId },
    data: { name: `The shop of ${email}` },
  });
  await db().user.create({
    data: {
      id: userId,
      name: "Asha",
      email,
      members: { create: { workspaceId } },
      sessions: {
        create: {
          id: crypto.randomUUID(),
          token: crypto.randomUUID(),
          expiresAt: new Date(Date.now() + 1_000_000),
        },
      },
      accounts: {
        create: {
          id: crypto.randomUUID(),
          accountId: userId,
          providerId: "credential",
        },
      },
    },
  });
  await db().verification.create({
    data: {
      id: crypto.randomUUID(),
      identifier: `reset-password:${userId}`,
      value: userId,
      expiresAt: new Date(),
    },
  });
  const text = { toAddress: email, subject: "Hello" };
  await db().email.createMany({ data: [{ ...text, workspaceId }, text] });

  const workflow = await t.workflow(
    workspaceId,
    [
      ["first", "ask", n("begin")],
      ["second", "ask", n("first")],
    ],
    ["begin > first", "first > second"],
  );
  const { workflowId, workflowVersionId } = workflow;
  const ofWorkflow = { workspaceId, workflowId };
  const run = (data: object = {}) =>
    db().run.create({
      data: {
        ...ofWorkflow,
        workflowVersionId,
        startNode: "begin",
        triggerData: [],
        status: "succeeded" as const,
        finishedAt: new Date(),
        ...data,
      },
    });
  const { id: runId } = await run();
  // The ids decide nothing: one that was split has more runs than go at once.
  await Promise.all(
    Array.from({ length: 130 }, (_, splitItem) =>
      run({ parentRunId: runId, splitItem }),
    ),
  );
  await run({ status: "waiting", finishedAt: null });
  const ofRun = { workspaceId, runId, nodeId: "first" };
  await db().runStep.create({ data: { ...ofRun, status: "succeeded" } });
  await db().approval.create({
    data: { ...ofRun, content: {}, expiresAt: new Date() },
  });
  await db().rememberedItem.create({
    data: { ...ofWorkflow, nodeId: "first", key: email },
  });
  await db().ownChange.create({
    data: {
      ...ofWorkflow,
      runId,
      resource: "sheet",
      place: "1",
      value: {},
      depth: 0,
    },
  });
  await db().runLine.create({
    data: {
      runId,
      ...ofWorkflow,
      number: 1,
      version: 1,
      status: "succeeded",
      startNode: "begin",
      createdAt: new Date(),
      actions: {
        create: {
          ...ofWorkflow,
          nodeId: "first",
          place: 0,
          version: 1,
          status: "succeeded",
          items: 1,
          finishedAt: new Date(),
        },
      },
    },
  });
  await db().runCount.create({ data: { ...ofWorkflow, runs: 1 } });
  await db().spreadsheet.create({
    data: {
      ...ofWorkflow,
      month: "2026-12",
      parts: { create: { workspaceId, place: 0, data: new Uint8Array(3) } },
    },
  });
  const connection = await db().connection.create({
    data: {
      workspaceId,
      app: "google",
      name: email,
      encryptedData: new Uint8Array(1),
      lockedKey: new Uint8Array(1),
      masterKeyVersion: "test",
    },
  });
  await db().askedTable.create({
    data: {
      workspaceId,
      connectionId: connection.id,
      nodeType: "google-sheets-read",
      nodeVersion: 1,
      file: "sheet",
    },
  });
  const check = await db().check.create({
    data: { workspaceId, connectionId: connection.id, resource: "sheet" },
  });
  await db().trigger.create({
    data: {
      ...ofWorkflow,
      type: "test-schedule",
      version: 1,
      settings: {},
      startNode: "begin",
      checkId: check.id,
    },
  });
  await db().file.create({
    data: {
      workspaceId,
      owner: "run",
      ownerId: runId,
      name: "one",
      contentType: "text/plain",
      s3Key: crypto.randomUUID(),
    },
  });
  await db().usage.create({
    data: { workspaceId, month: new Date("2026-12-01") },
  });
  await db().payment.create({
    data: {
      workspaceId,
      source: "byHand",
      sourceId: `UPI-${email}`,
      plan: "basic",
      amountPaise: 200_000,
      startsAt: new Date(),
      endsAt: new Date(),
    },
  });
  const key = `runs/${runId}/first.json`;
  await files.save(workspaceId, key, file);
  return { workspaceId, workflow, userId, email, key };
}

type Customer = Awaited<ReturnType<typeof customer>>;

/** How many rows each table has of them, by the table's name. */
async function rowsOf({ workspaceId, userId, email }: Customer) {
  const tables = await db().$queryRaw<{ name: string }[]>`
    SELECT table_name AS name FROM information_schema.columns
    WHERE table_schema = 'public' AND column_name = 'workspace_id'`;
  const counted = await Promise.all(
    tables.map(async ({ name }) => {
      const [row] = await db().$queryRawUnsafe<{ rows: number }[]>(
        `SELECT count(*)::int AS rows FROM "${name}" WHERE workspace_id = $1::uuid`,
        workspaceId,
      );
      return [name, row?.rows ?? 0] as const;
    }),
  );
  return {
    ...Object.fromEntries(counted),
    workspaces: await db().workspace.count({ where: { id: workspaceId } }),
    users: await db().user.count({ where: { id: userId } }),
    sessions: await db().session.count({ where: { userId } }),
    accounts: await db().account.count({ where: { userId } }),
    links: await db().verification.count({ where: { value: userId } }),
    letters: await db().email.count({ where: { toAddress: email } }),
  };
}

const hasFile = ({ workspaceId, key }: Customer) =>
  files.read(workspaceId, key).then(
    () => true,
    () => false,
  );

test("deleting a customer leaves nothing of them, and all of the others", async () => {
  const gone = await customer("gone@example.com");
  const stays = await customer("stays@example.com");
  const before = await rowsOf(stays);
  // A new table must be filled above, or this test would not see it.
  expect(Object.entries(before).filter(([, rows]) => rows === 0)).toEqual([]);

  await deleteCustomer(db(), files, gone);

  const after = Object.values(await rowsOf(gone));
  expect(after.filter((rows) => rows > 0)).toEqual([]);
  expect(await hasFile(gone)).toBe(false);
  expect(await rowsOf(stays)).toEqual(before);
  expect(await hasFile(stays)).toBe(true);
});

test("somebody who is in another workspace too can still sign in", async () => {
  const gone = await customer("both@example.com");
  const other = await t.workspace();
  const { userId } = gone;
  await db().member.create({ data: { workspaceId: other, userId } });
  await deleteCustomer(db(), files, gone);
  expect(await rowsOf(gone)).toMatchObject({
    workspaces: 0,
    members: 0,
    users: 1,
    sessions: 1,
  });
});

test("a step that is working ends first, so its file goes too", async () => {
  const gone = await customer("busy@example.com");
  const { workspaceId, workflow } = gone;
  const answer = Promise.withResolvers<void>();
  const sent: number[] = [];
  const worker = t.worker({
    answer: async (request) => {
      sent.push(sentNumber(request));
      await answer.promise;
      await files.save(workspaceId, "runs/late/first.json", file);
      return undefined;
    },
  });
  onTestFinished(async () => {
    worker.stop();
    await worker.finished;
  });
  await t.start(workflow, [{ n: 1 }]);
  await until(() => sent.length === 1);

  const deleting = deleteCustomer(db(), files, gone);
  // Nobody can come in any more, but the run is still there.
  await until(async () => (await rowsOf(gone)).users === 0);
  expect(await rowsOf(gone)).toMatchObject({ workspaces: 1 });
  answer.resolve();
  await deleting;
  // The second step was never sent.
  expect(sent).toEqual([1]);
  expect(await hasFile({ ...gone, key: "runs/late/first.json" })).toBe(false);
  expect((await rowsOf(gone)).workspaces).toBe(0);
});

test("after a fault on the way, the owner finds the customer and finishes", async () => {
  const gone = await customer("fault@example.com");
  const broken = {
    ...files,
    removeFolder: () => Promise.reject(new Error("The bucket is away")),
  };
  await expect(deleteCustomer(db(), broken, gone)).rejects.toThrow("away");
  const [found] = await findWorkspaces(db(), {
    search: gone.workspaceId,
    atMost: 2,
  });
  expect(found).toMatchObject({ id: gone.workspaceId, people: [] });
  await deleteCustomer(db(), files, gone);
  expect((await rowsOf(gone)).workspaces).toBe(0);
  expect(await hasFile(gone)).toBe(false);
});

test("a step that does not end stops the deleting, and says what to do", async () => {
  const gone = await customer("stuck@example.com");
  const { workspaceId } = gone;
  await db().run.updateMany({
    where: { workspaceId, status: "waiting" },
    data: {
      status: "running",
      claimedBy: "somebody",
      claimExpiresAt: new Date(Date.now() + 60_000),
    },
  });
  const settings = { longestWaitMs: 0 };
  await expect(deleteCustomer(db(), files, gone, settings)).rejects.toThrow(
    "Run the same command again",
  );
  expect((await rowsOf(gone)).workspaces).toBe(1);
});

// ------------------------------------------------------- The owner's command

async function command(...typed: string[]) {
  const program = spawn(
    process.execPath,
    ["node_modules/tsx/dist/cli.mjs", "scripts/owner/customer-delete.ts"],
    {
      env: {
        ...process.env,
        DATABASE_URL: t.databaseUrl(),
        FILES_BUCKET: "",
        FILES_FOLDER: folder,
      },
    },
  );
  let said = "";
  for (const stream of [program.stdout, program.stderr]) {
    stream.on("data", (data) => {
      said += data;
    });
  }
  const closed = new Promise((resolve) => program.on("close", resolve));
  program.stdin.end(typed.map((line) => `${line}\n`).join(""));
  const code = await closed;
  return { said, code };
}

test("the owner sees what goes, and only the whole address deletes it", async () => {
  const gone = await customer("asks@example.com");
  const unsure = await command("asks@", "1", "yes");
  expect(unsure.code).toBe(1);
  expect(unsure.said).toContain("1 workflow, 1 run, 1 connected account");
  expect(unsure.said).toContain("₹2,000 for Basic, UPI-asks@example.com");
  expect(unsure.said).toContain("Nothing was changed.");
  expect((await rowsOf(gone)).workspaces).toBe(1);

  const { said, code } = await command("asks@", "1", "Asks@example.com");
  expect(said).toContain(`Its id was ${gone.workspaceId}`);
  expect(code).toBe(0);
  expect((await rowsOf(gone)).workspaces).toBe(0);
  expect(await hasFile(gone)).toBe(false);
});
