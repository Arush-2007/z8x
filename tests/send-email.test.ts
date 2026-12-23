import { saveLogin } from "@z8x/adapters/postgres";
import { findLogin } from "@z8x/core/connections";
import type { HttpRequest, HttpResponse } from "@z8x/core/contracts";
import { nodes } from "@z8x/nodes";
import { beforeAll, expect, onTestFinished, test } from "vitest";
import { type Answer, engineTest } from "./engine/setup";
import { orders, publishReal } from "./real-workflow";

const t = engineTest();
beforeAll(t.findUrl);

const FILES = "https://www.googleapis.com/auth/drive.file";
const SEND = "https://www.googleapis.com/auth/gmail.send";
const env = { GOOGLE_CLIENT_ID: "us", GOOGLE_CLIENT_SECRET: "secret" };

/** Runs a workflow that writes to each of three customers. */
async function start(answer: Answer) {
  const workspaceId = await t.workspace();
  const google = findLogin("google");
  if (!google) throw new Error("Google is not in the list");
  const adapters = t.adapters(answer, { env, logins: [google] });
  const connect = async (token: string, scopes: string[]) =>
    saveLogin(t.database(), {
      workspaceId,
      app: "google",
      name: "Asha",
      account: { id: "p1", name: "asha@gmail.test" },
      scopes,
      sealed: await adapters.keys.seal(
        workspaceId,
        JSON.stringify({ access_token: token, refresh_token: "again" }),
      ),
    });
  const { id: connectionId } = await connect("files-only", [FILES]);
  const { startNode, ...ids } = await publishReal(
    t.database(),
    workspaceId,
    [
      [
        "mail",
        "gmail-send",
        {
          to: ["c@<order.body.number>@@example.com"],
          subject: "Order @<order.body.number>@",
          body: "Thank you",
        },
        connectionId,
      ],
    ],
    ["order > mail"],
  );
  const { id: runId } = await t.database().run.create({
    data: { ...ids, startNode, triggerData: orders(3) },
  });
  const worker = t.worker({ adapters, nodes });
  onTestFinished(async () => {
    worker.stop();
    await worker.finished;
  });
  await t.settled([runId]);
  return { workspaceId, connectionId, connect, runId };
}

const isRenewal = ({ url }: HttpRequest) => url.includes("oauth2");
const recipientOf = ({ body }: HttpRequest) =>
  Buffer.from((body as { raw: string }).raw, "base64url")
    .toString()
    .match(/^To: (.*)$/m)?.[1]
    ?.trim();

test("a run without the permission waits, and sends each email once it is allowed", async () => {
  const sent: (string | undefined)[] = [];
  const { connect, connectionId, runId } = await start(
    (request): Partial<HttpResponse> => {
      if (isRenewal(request)) return { body: { access_token: "files-only" } };
      if (request.headers?.Authorization !== "Bearer with-emails") {
        const errors = [{ reason: "insufficientPermissions" }];
        return { status: 403, body: { error: { errors } } };
      }
      sent.push(recipientOf(request));
      return { body: { id: `m${sent.length}` } };
    },
  );
  expect((await t.run(runId)).status).toBe("paused");
  // The login itself is good, and Sheets steps go on using it.
  const login = () =>
    t.database().connection.findUniqueOrThrow({ where: { id: connectionId } });
  expect((await login()).refusedAt).toBeNull();
  const waiting = (await t.steps(runId)).find(({ error }) => error !== null);
  expect(waiting?.error).toMatchObject({
    kind: "sign-in-expired",
    message: expect.stringContaining("press “Allow”"),
  });

  expect(await connect("with-emails", [FILES, SEND])).toEqual({
    id: connectionId,
  });
  await t.settled([runId]);
  expect((await t.run(runId)).status).toBe("succeeded");
  expect(sent).toEqual(["c1@example.com", "c2@example.com", "c3@example.com"]);
});

test("an email that may have been sent is never sent again by itself", async () => {
  const sent: (string | undefined)[] = [];
  const { runId } = await start((request): Partial<HttpResponse> => {
    sent.push(recipientOf(request));
    return sent.length === 2 ? { status: 503 } : { body: { id: "m" } };
  });
  expect((await t.run(runId)).status).toBe("paused");
  expect(sent).toEqual(["c1@example.com", "c2@example.com"]);
});
