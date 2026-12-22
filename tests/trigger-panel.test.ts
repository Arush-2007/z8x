import {
  readTimeZone,
  readTriggerSetup,
  replaceWebhookToken,
  triggerStore,
} from "@z8x/adapters/postgres";
import { expect, test } from "vitest";
import { testDatabase } from "./database";
import { makeConnection, makeWorkspace, publish } from "./trigger-setup";

const database = testDatabase();

const newForm = async () => {
  const { workspaceId, workflowId } = await publish(
    database(),
    { workspaceId: await makeWorkspace(database()) },
    { form: { type: "google-form" } },
  );
  return { workspaceId, workflowId, stepId: "form" };
};

test("a trigger is found once it is published", async () => {
  const step = await newForm();
  const found = await readTriggerSetup(database(), step);
  expect(found?.trigger).toEqual({
    type: "google-form",
    version: 1,
    webhookToken: expect.stringMatching(/^[0-9a-f-]{36}$/),
    failures: 0,
    error: null,
  });
  const other = { ...step, stepId: "not-yet" };
  expect(await readTriggerSetup(database(), other)).toEqual({ trigger: null });
});

test("a new address ends the old one at once, and publishing keeps it", async () => {
  const step = await newForm();
  const before = await readTriggerSetup(database(), step);
  const replaced = await replaceWebhookToken(database(), step);
  expect(replaced?.webhookToken).not.toBe(before?.trigger?.webhookToken);

  const { findWebhook } = triggerStore(database());
  expect(await findWebhook(before?.trigger?.webhookToken ?? "")).toBeNull();
  expect(await findWebhook(replaced?.webhookToken ?? "")).toMatchObject({
    workflowId: step.workflowId,
  });
  await publish(database(), step, { form: { type: "google-form" } });
  const after = await readTriggerSetup(database(), step);
  expect(after?.trigger?.webhookToken).toBe(replaced?.webhookToken);
});

test("says why a trigger that watches something is silent", async () => {
  const workspaceId = await makeWorkspace(database());
  const connectionId = await makeConnection(database(), workspaceId);
  const { workflowId } = await publish(
    database(),
    { workspaceId },
    {
      watch: {
        type: "test-sheet",
        settings: { sheet: "s", tab: "t" },
        connectionId,
      },
    },
  );
  const error = { kind: "sign-in-expired", message: "Sign in again" } as const;
  await database().check.updateMany({
    where: { workspaceId },
    data: { failures: 3, error },
  });
  expect(
    await readTriggerSetup(database(), {
      workspaceId,
      workflowId,
      stepId: "watch",
    }),
  ).toMatchObject({ trigger: { failures: 3, error } });
});

test("another workspace can neither read nor replace an address", async () => {
  const [step, other] = [await newForm(), await newForm()];
  const asOther = { ...step, workspaceId: other.workspaceId };
  expect(await readTriggerSetup(database(), asOther)).toBeNull();
  expect(await replaceWebhookToken(database(), asOther)).toBeNull();
  const nonsense = { ...step, workflowId: "no id" };
  expect(await readTriggerSetup(database(), nonsense)).toBeNull();
  expect(await replaceWebhookToken(database(), nonsense)).toBeNull();
});

test("each workspace has its own time zone", async () => {
  const usual = await makeWorkspace(database());
  const other = await makeWorkspace(database(), { timeZone: "Asia/Dubai" });
  expect(await readTimeZone(database(), usual)).toBe("Asia/Kolkata");
  expect(await readTimeZone(database(), other)).toBe("Asia/Dubai");
});
