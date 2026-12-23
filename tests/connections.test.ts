import {
  type Database,
  deleteLogin,
  listLogins,
  publishDraft,
  readAppsOfLogins,
  readLogin,
  readLoginUses,
  renameLogin,
  replaceSecret,
  saveLogin,
  startTestRun,
} from "@z8x/adapters/postgres";
import type { AppLogin, Login } from "@z8x/core/connections";
import type {
  HttpRequest,
  HttpResponse,
  WorkflowDraft,
} from "@z8x/core/contracts";
import { SignInExpiredError, TemporaryError } from "@z8x/core/node-format";
import { nodes as realNodes } from "@z8x/nodes";
import { beforeAll, describe, expect, onTestFinished, test, vi } from "vitest";
import { keyVaultFor } from "../packages/adapters/keys/vault";
import { type Answer, engineTest, pause } from "./engine/setup";
import { fakeKms } from "./fake-kms";
import { makeConnection, publish } from "./trigger-setup";

const t = engineTest();
beforeAll(t.findUrl);
const db = (): Database => t.database();

/** The keys of `engineTest` only turn text into bytes, so a test can read them. */
const seal = (secrets: Record<string, string>) =>
  t.adapters().keys.seal("", JSON.stringify(secrets));
const textOf = async (id: string) => {
  const row = await db().connection.findUniqueOrThrow({ where: { id } });
  return JSON.parse(Buffer.from(row.encryptedData).toString());
};

const madeUp: AppLogin = {
  kind: "app",
  app: "example",
  name: "Example",
  icon: "globe",
  description: "Only for tests",
  authorizeUrl: "https://example.test/authorize",
  tokenUrl: "https://example.test/token",
  scopes: [],
  clientAuth: "body",
  settings: { clientId: "EXAMPLE_ID", clientSecret: "EXAMPLE_SECRET" },
  account: { id: "id", name: "name" },
};
const env = { EXAMPLE_ID: "us", EXAMPLE_SECRET: "our-secret" };
const asha = { id: "asha", name: "asha@example.test" };

async function save(
  workspaceId: string,
  { token = "old", account = asha as typeof asha | null, app = "example" } = {},
) {
  const { id } = await saveLogin(db(), {
    workspaceId,
    app,
    name: account?.name ?? "A key",
    account,
    scopes: ["read"],
    sealed: await seal({ access_token: token, refresh_token: `${token}-r` }),
  });
  return id;
}

describe("the logins of a workspace", () => {
  test("nothing of another workspace is reached, and nothing secret returned", async () => {
    const [ours, theirs] = [await t.workspace(), await t.workspace()];
    const connectionId = await save(theirs);
    const foreign = { workspaceId: ours, connectionId };

    expect(await listLogins(db(), { workspaceId: ours })).toEqual([]);
    expect(await readLogin(db(), foreign)).toBeNull();
    expect(await readLoginUses(db(), foreign)).toEqual([]);
    expect(await renameLogin(db(), { ...foreign, name: "Mine" })).toBe(false);
    expect(await deleteLogin(db(), foreign)).toBeNull();
    const steps = [{ connectionId }] as WorkflowDraft["steps"];
    expect(await readAppsOfLogins(db(), { workspaceId: ours, steps })).toEqual(
      new Map(),
    );
    const secret = {
      account: asha,
      scopes: [],
      sealed: await seal({ token: "mine" }),
    };
    expect(
      await replaceSecret(db(), { ...foreign, app: "example", ...secret }),
    ).toBeNull();
    const store = t.adapters().connections;
    const sealed = (await store.read(theirs, [connectionId])).get(connectionId);
    if (!sealed) throw new Error("It was not saved");
    await expect(store.refresh(ours, sealed)).rejects.toThrow(
      SignInExpiredError,
    );

    // The same account in our own workspace is a login of its own.
    expect(await save(ours)).not.toBe(connectionId);
    const [login] = await listLogins(db(), { workspaceId: theirs });
    expect(login).toEqual({
      id: connectionId,
      app: "example",
      name: "asha@example.test",
      accountName: "asha@example.test",
      scopes: ["read"],
      refusedAt: null,
      createdAt: expect.any(Date),
      updatedAt: expect.any(Date),
    });
  });

  test("an id that cannot exist finds nothing", async () => {
    const place = { workspaceId: await t.workspace(), connectionId: "../1" };
    expect(await readLogin(db(), place)).toBeNull();
    expect(await deleteLogin(db(), place)).toBeNull();
    expect(await renameLogin(db(), { ...place, name: "a" })).toBe(false);
    expect(await readLoginUses(db(), place)).toEqual([]);
  });

  test("an account that is connected twice is renewed, and keeps its name", async () => {
    const workspaceId = await t.workspace();
    const [first, again] = await Promise.all([
      save(workspaceId, { token: "one" }),
      save(workspaceId, { token: "one" }),
    ]);
    expect(again).toBe(first);
    await renameLogin(db(), {
      workspaceId,
      connectionId: first,
      name: "Shop",
    });
    await db().connection.update({
      where: { id: first },
      data: { refusedAt: new Date() },
    });
    expect(await save(workspaceId, { token: "two" })).toBe(first);
    expect(await listLogins(db(), { workspaceId })).toMatchObject([
      { name: "Shop", refusedAt: null },
    ]);
    expect(await textOf(first)).toMatchObject({ access_token: "two" });

    // Keys without an account cannot be told apart, so each is saved.
    const [a, b] = [
      await save(workspaceId, { account: null }),
      await save(workspaceId, { account: null }),
    ];
    expect(a).not.toBe(b);
  });

  test("a new secret must be of the same account and app", async () => {
    const workspaceId = await t.workspace();
    const connectionId = await save(workspaceId);
    const replace = async (app: string, account: typeof asha | null) =>
      replaceSecret(db(), {
        workspaceId,
        connectionId,
        app,
        account,
        scopes: [],
        sealed: await seal({ access_token: "new" }),
      });
    expect(await replace("example", { id: "ben", name: "Ben" })).toBe(
      "other-account",
    );
    expect(await replace("telegram", asha)).toBeNull();
    expect(await textOf(connectionId)).toMatchObject({ access_token: "old" });
    expect(await replace("example", asha)).toBe("replaced");
    expect(await textOf(connectionId)).toEqual({ access_token: "new" });
  });
});

describe("renewing", () => {
  /** Two workers, and an app that takes a moment to answer. */
  async function workers(answer: Answer, logins: Login[] = [madeUp]) {
    const workspaceId = await t.workspace();
    const id = await save(workspaceId);
    const asked: HttpRequest[] = [];
    const slow: Answer = async (request) => {
      asked.push(request);
      await pause(50);
      return answer(request);
    };
    const stores = [1, 2].map(
      () => t.adapters(slow, { env, logins }).connections,
    );
    const [one, two] = stores as [(typeof stores)[0], (typeof stores)[0]];
    const refused = (await one.read(workspaceId, [id])).get(id);
    if (!refused) throw new Error("It was not saved");
    const row = () => db().connection.findUniqueOrThrow({ where: { id } });
    return { workspaceId, id, asked, one, two, refused, row };
  }

  test("happens once, however many steps and workers ask for it", async () => {
    const { workspaceId, id, asked, one, two, refused } = await workers(() => ({
      body: { access_token: "new" },
    }));
    const all = await Promise.all(
      [one, one, two, two].map((store) => store.refresh(workspaceId, refused)),
    );
    expect(asked).toHaveLength(1);
    expect(asked[0]?.body).toBe(
      "grant_type=refresh_token&refresh_token=old-r&client_id=us&client_secret=our-secret",
    );
    for (const { sealed } of all) {
      expect(Buffer.from(sealed.encryptedData).toString()).toContain('"new"');
    }
    // This app gave no new refresh token, so the old one still counts.
    expect(await textOf(id)).toEqual({
      access_token: "new",
      refresh_token: "old-r",
    });
  });

  test("Google is asked once by two workers, and keeps its refresh token", async () => {
    const workspaceId = await t.workspace();
    const id = await save(workspaceId, { app: "google" });
    const asked: HttpRequest[] = [];
    const stores = [1, 2].map(
      () =>
        t.adapters(
          async (request) => {
            asked.push(request);
            await pause(50);
            // As Google documents it: no new refresh token.
            return {
              body: {
                access_token: "new",
                expires_in: 3599,
                scope: "https://www.googleapis.com/auth/drive.file",
                token_type: "Bearer",
              },
            };
          },
          {
            env: { GOOGLE_CLIENT_ID: "us", GOOGLE_CLIENT_SECRET: "our-secret" },
          },
        ).connections,
    );
    const refused = (await stores[0]?.read(workspaceId, [id]))?.get(id);
    if (!refused) throw new Error("It was not saved");
    await Promise.all(
      stores.map((store) => store.refresh(workspaceId, refused)),
    );
    expect(asked).toMatchObject([
      { method: "POST", url: "https://oauth2.googleapis.com/token" },
    ]);
    expect(await textOf(id)).toMatchObject({
      access_token: "new",
      refresh_token: "old-r",
    });
  });

  test("many renewals at a slow app leave database connections for the rest", async () => {
    const workspaceId = await t.workspace();
    let atOnce = 0;
    let most = 0;
    const { connections } = t.adapters(
      async () => {
        most = Math.max(most, ++atOnce);
        await pause(30);
        atOnce--;
        return { body: { access_token: "new" } };
      },
      { env, logins: [madeUp] },
    );
    const ids: string[] = [];
    for (let n = 0; n < 8; n++) {
      const account = { id: `a${n}`, name: `a${n}@example.test` };
      ids.push(await save(workspaceId, { account }));
    }
    const refused = [...(await connections.read(workspaceId, ids)).values()];
    const renewed = await Promise.all(
      refused.map((one) => connections.refresh(workspaceId, one)),
    );
    expect(renewed).toHaveLength(8);
    expect(most).toBe(3);
  });

  test("a refusal is remembered until the person logs in again", async () => {
    const { workspaceId, one, refused, row } = await workers(() => ({
      status: 400,
      body: { error: "invalid_grant" },
    }));
    const renewing = one.refresh(workspaceId, refused);
    await expect(renewing).rejects.toThrow(SignInExpiredError);
    await expect(renewing).rejects.toThrow(
      "Example no longer accepts this login. Connect it again in Credentials.",
    );
    expect((await row()).refusedAt).toBeInstanceOf(Date);
    await save(workspaceId, { token: "newest" });
    expect((await row()).refusedAt).toBeNull();
    // Somebody else has renewed it, so nobody asks the app.
    const { sealed } = await one.refresh(workspaceId, refused);
    expect(Buffer.from(sealed.encryptedData).toString()).toContain("newest");
  });

  test("an app that is down is asked again later", async () => {
    const { workspaceId, one, refused, row } = await workers(() => ({
      status: 503,
    }));
    await expect(one.refresh(workspaceId, refused)).rejects.toThrow(
      TemporaryError,
    );
    expect((await row()).refusedAt).toBeNull();
  });

  test("a KMS that fails never costs a refresh token that counts only once", async () => {
    const kms = await fakeKms();
    for (const [name, value] of Object.entries(kms.env)) {
      vi.stubEnv(name, value);
    }
    const log = vi.spyOn(console, "error").mockImplementation(() => {});
    onTestFinished(() => {
      kms.close();
      vi.unstubAllEnvs();
      log.mockRestore();
    });
    const keys = keyVaultFor(kms.env);
    const workspaceId = await t.workspace();
    const { id } = await saveLogin(db(), {
      workspaceId,
      app: "example",
      name: "Asha",
      account: asha,
      scopes: [],
      sealed: await keys.seal(
        workspaceId,
        JSON.stringify({ access_token: "a0", refresh_token: "r0" }),
      ),
    });

    // Each refresh token counts once, and KMS stops while the app answers.
    let given = 0;
    let isKmsLost = true;
    const { connections } = t.adapters(
      ({ body }): Partial<HttpResponse> => {
        const token = new URLSearchParams(String(body)).get("refresh_token");
        if (token !== `r${given}`) {
          return { status: 400, body: { error: "invalid_grant" } };
        }
        given++;
        if (isKmsLost) kms.failWith("KMSInternalException");
        return {
          body: { access_token: `a${given}`, refresh_token: `r${given}` },
        };
      },
      { env, logins: [madeUp], keys },
    );
    const renew = async () => {
      const saved = (await connections.read(workspaceId, [id])).get(id);
      if (!saved) throw new Error("It was not saved");
      return connections.refresh(workspaceId, saved);
    };

    const renewed = await renew();
    // Now KMS is gone before the app is asked, so the app is not asked.
    await expect(renew()).rejects.toThrow(TemporaryError);
    expect(given).toBe(1);
    kms.failWith(null);
    expect(JSON.parse(await keys.open(workspaceId, renewed.sealed))).toEqual({
      access_token: "a1",
      refresh_token: "r1",
    });

    // It fails only for the new key, after the old one was opened.
    isKmsLost = false;
    kms.failWith("KMSInternalException", "GenerateDataKey");
    await expect(renew()).rejects.toThrow(TemporaryError);
    expect(given).toBe(1);
    kms.failWith(null);
    await renew();
    expect(given).toBe(2);
    const row = await db().connection.findUniqueOrThrow({ where: { id } });
    expect(row.refusedAt).toBeNull();
  });

  test("a key can only be replaced by the person", async () => {
    const key: Login = {
      kind: "key",
      app: "example",
      name: "Example",
      icon: "globe",
      description: "",
      ways: [],
    };
    const { workspaceId, asked, one, refused, row } = await workers(
      () => ({}),
      [key],
    );
    await expect(one.refresh(workspaceId, refused)).rejects.toThrow(
      "Example: the key was not accepted. It may be wrong or expired. Replace it in Credentials.",
    );
    expect(asked).toEqual([]);
    expect((await row()).refusedAt).toBeInstanceOf(Date);
  });
});

describe("what waited for a login", () => {
  test("runs that paused for it go on, and no others", async () => {
    const workspaceId = await t.workspace();
    const ashas = await save(workspaceId);
    const bens = await save(workspaceId, {
      account: { id: "ben", name: "Ben" },
    });
    const flow = (connectionId: string) =>
      t.workflow(
        workspaceId,
        [["me", "signed", { n: "@<begin.n>@" }, connectionId]],
        ["begin > me"],
      );
    let accepted = "nothing";
    const loop = t.worker({
      adapters: {
        ...t.adapters(),
        http: {
          async send(_request, connection) {
            if (connection?.secrets.access_token !== accepted) {
              throw new SignInExpiredError("401");
            }
            return { status: 200, headers: {}, body: null };
          },
        },
      },
    });
    const [ofAsha = "", unsure = ""] = await t.start(
      await flow(ashas),
      [{ n: 1 }],
      2,
    );
    const [ofBen = ""] = await t.start(await flow(bens));
    await t.settled([ofAsha, unsure, ofBen]);
    // Something of this run may have been sent, and a person has to say so first.
    await db().runStep.create({
      data: {
        workspaceId,
        runId: unsure,
        nodeId: "other",
        itemIndex: 0,
        status: "waiting",
        error: { kind: "unknown", message: "No answer" },
      },
    });

    accepted = "new";
    await save(workspaceId, { token: "new" });
    await t.settled([ofAsha]);
    expect((await t.run(ofAsha)).status).toBe("succeeded");
    expect((await t.run(unsure)).status).toBe("paused");
    expect((await t.run(ofBen)).status).toBe("paused");
    loop.stop();
    await loop.finished;
  });

  test("its checks are due at once", async () => {
    const workspaceId = await t.workspace();
    const connectionId = await save(workspaceId, { app: "google" });
    await publish(
      db(),
      { workspaceId },
      {
        sheet: {
          type: "test-sheet",
          connectionId,
          settings: { sheet: "s", tab: "A" },
        },
      },
    );
    const check = () =>
      db().check.findFirstOrThrow({ where: { connectionId } });
    const later = new Date(Date.now() + 3_600_000);
    await db().check.updateMany({
      where: { connectionId },
      data: { nextCheckAt: later },
    });
    await save(workspaceId, { app: "google", token: "new" });
    expect((await check()).nextCheckAt.getTime()).toBeLessThan(
      Date.now() + 1000,
    );
  });
});

describe("deleting", () => {
  test("names the workflows that would miss it", async () => {
    const workspaceId = await t.workspace();
    const connectionId = await save(workspaceId);
    const step = {
      id: "me",
      name: "me",
      type: "signed",
      version: 1,
      settings: {},
      connectionId,
    };
    const { workflowId } = await t.workflow(
      workspaceId,
      [["me", "signed", { n: "1" }, connectionId]],
      ["begin > me"],
    );
    const { id: activeVersionId } = await db().workflowVersion.findFirstOrThrow(
      { where: { workflowId } },
    );
    // Only its live version still uses the login.
    await db().workflow.update({
      where: { id: workflowId },
      data: { name: "B", activeVersionId, draft: { steps: [] } },
    });
    await db().workflow.createMany({
      data: [
        { workspaceId, name: "A", draft: { steps: [step] } },
        {
          workspaceId,
          name: "C",
          draft: { steps: [{ ...step, connectionId: null }] },
        },
      ],
    });
    expect(
      await readLoginUses(db(), { workspaceId, connectionId }),
    ).toMatchObject([
      { name: "A", isLive: false },
      { id: workflowId, name: "B", isLive: true },
    ]);
    expect(await deleteLogin(db(), { workspaceId, connectionId })).toBe(
      "deleted",
    );
    expect(await listLogins(db(), { workspaceId })).toEqual([]);
  });

  test("a login that a published trigger watches with stays", async () => {
    const workspaceId = await t.workspace();
    const connectionId = await makeConnection(db(), workspaceId);
    const watching = {
      sheet: {
        type: "test-sheet",
        connectionId,
        settings: { sheet: "s", tab: "A" },
      },
    };
    const { workflowId } = await publish(db(), { workspaceId }, watching);
    const place = { workspaceId, connectionId };
    expect(await deleteLogin(db(), place)).toBe("watched");
    expect(await db().check.count({ where: { connectionId } })).toBe(1);

    // Its check stays behind for a while when the trigger is gone.
    await publish(
      db(),
      { workspaceId, workflowId },
      { form: { type: "google-form" } },
    );
    expect(await db().check.count({ where: { connectionId } })).toBe(1);
    expect(await deleteLogin(db(), place)).toBe("deleted");
  });
});

test("a draft with a login that is gone, or of another workspace, is not published", async () => {
  const [workspaceId, others] = [await t.workspace(), await t.workspace()];
  const [ours, theirs] = [
    await save(workspaceId, { app: "web-login", account: null }),
    await save(others, { app: "web-login", account: null }),
  ];
  const publishWith = async (connectionId: string) => {
    const step = { version: 1, settings: {}, connectionId: null };
    const { id: workflowId } = await db().workflow.create({
      data: {
        workspaceId,
        name: "Test",
        draft: {
          inputs: [],
          steps: [
            { ...step, id: "1", name: "START", type: "manual-trigger" },
            {
              ...step,
              id: "2",
              name: "CALL",
              type: "http-request",
              settings: { method: "GET", url: "https://example.com" },
              connectionId,
            },
          ],
          lines: [{ from: "1", to: "2", branch: null }],
        },
      },
    });
    const scope = { workspaceId, workflowId };
    const options = { revision: 0, nodes: realNodes };
    return [
      await startTestRun(db(), scope, options),
      await publishDraft(db(), scope, options),
    ];
  };
  expect(await publishWith(ours)).toMatchObject([
    { result: "started" },
    { result: "published" },
  ]);
  for (const gone of [theirs, crypto.randomUUID(), "copied"]) {
    const refused = {
      result: "refused",
      problems: [
        {
          stepId: "2",
          kind: "connection",
          message:
            "“CALL” uses a login that no longer exists. Choose another one.",
        },
      ],
    };
    expect(await publishWith(gone)).toMatchObject([refused, refused]);
  }
});
