import { createHmac } from "node:crypto";
import { saveWorkflowVersion } from "@z8x/adapters/postgres";
import { workflowDraft } from "@z8x/core/contracts";
import { prepareVersion } from "@z8x/core/references";
import { webhookSecret } from "@z8x/core/triggers";
import { nodes } from "@z8x/nodes";
import { webhookKey } from "./settings";
import { expect, test } from "./setup";

// Neither the uptime check nor the senders of webhooks can sign in.

test("the health address answers", async ({ request, database }) => {
  await database.worker.create({ data: { id: `worker-${Date.now()}` } });
  const answer = await request.get("/health", { maxRedirects: 0 });
  expect(await answer.json()).toEqual({ ok: true, problems: [] });
  expect(answer.status()).toBe(200);
});

test("a signed webhook starts a run", async ({ request, database }) => {
  const draft = workflowDraft.parse({
    inputs: [],
    lines: [],
    steps: [
      {
        id: "form",
        name: "form",
        type: "google-form",
        version: 1,
        settings: {},
      },
    ],
  });
  const { id: workflowId, workspaceId } = await database.workflow.create({
    data: {
      name: "Form",
      draft,
      workspace: { create: { name: "Of the webhook" } },
    },
  });
  await saveWorkflowVersion(database, {
    workspaceId,
    workflowId,
    document: prepareVersion(draft, nodes),
    isPrivate: false,
    nodes,
  });
  const { webhookToken } = await database.trigger.findFirstOrThrow({
    where: { workflowId },
  });

  const body = JSON.stringify({
    formId: "form-1",
    formTitle: "Test drive",
    responseId: "a",
    timestamp: "2027-01-01T09:00:00Z",
    respondentEmail: "",
    responses: { Name: "Asha" },
  });
  const send = (signature: string) =>
    request.post(`/webhooks/${webhookToken}`, {
      data: Buffer.from(body),
      headers: { "X-Z8x-Signature": signature },
      maxRedirects: 0,
    });
  const secret = await webhookSecret(webhookKey, webhookToken);
  const signature = createHmac("sha256", secret).update(body).digest("hex");
  expect((await send("sha256=wrong")).status()).toBe(401);
  expect((await send(`sha256=${signature}`)).status()).toBe(200);
  expect(await database.run.count({ where: { workflowId } })).toBe(1);
  // The health address would report it as waiting too long.
  await database.workspace.delete({ where: { id: workspaceId } });
});
