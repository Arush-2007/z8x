import { triggerStore } from "@z8x/adapters/postgres";
import type { Adapters, HttpRequest } from "@z8x/core/contracts";
import { nodes } from "@z8x/nodes";
import { beforeAll, expect, onTestFinished, test } from "vitest";
import { engineTest } from "../engine/setup";
import {
  eventually,
  lookNow,
  makeWorkspace,
  publish,
  runsOf,
  startLoop,
} from "../trigger-setup";
import { FakeForms, FORM, FORM_RESOURCE } from "./fake-forms";

const t = engineTest();
beforeAll(t.findUrl);

/** Both loops of the worker, with real nodes and a stand-in for Google. */
test("an answer starts a run, and its values reach the next step after a rename", async () => {
  const google = new FakeForms(
    { title: "Name", id: "1a" },
    { title: "Phone", id: "2b" },
    { title: "Phone", id: "3c" },
  );
  const sent: HttpRequest[] = [];
  const adapters: Adapters = {
    ...t.adapters(),
    http: {
      send: async (request) => {
        if (request.url.includes("forms.googleapis.com")) {
          return google.send(request);
        }
        sent.push(request);
        return { status: 200, headers: {}, body: {} };
      },
    },
    triggers: triggerStore(t.database()),
  };
  const workspaceId = await makeWorkspace(t.database());
  const sealed = await adapters.keys.seal(
    workspaceId,
    JSON.stringify({ access_token: "token", refresh_token: "refresh" }),
  );
  const { id: connectionId } = await t.database().connection.create({
    data: { workspaceId, app: "google", name: "Asha", ...sealed },
  });
  startLoop(t.database(), nodes, adapters);
  const worker = t.worker({ adapters, nodes });
  onTestFinished(async () => {
    worker.stop();
    await worker.finished;
  });

  const scope = await publish(
    t.database(),
    { workspaceId },
    {
      form: {
        ...{ type: "google-form", version: 2, connectionId },
        settings: { formId: FORM },
      },
      tell: {
        type: "http-request",
        settings: {
          method: "POST",
          url: "https://example.test/leads",
          body: { lead: "@<form.answers.1a>@ @<form.answers.3c>@" },
        },
      },
    },
    { nodes, lines: [{ from: "form", to: "tell" }] },
  );
  await lookNow(t.database(), FORM_RESOURCE);
  google.form.parts[0] = { title: "Full name", id: "1a" };
  google.answer("r1", { "1a": "Asha", "2b": "98", "3c": "97" });
  google.answer("r2", { "1a": "Ravi" });
  await lookNow(t.database(), FORM_RESOURCE);

  await eventually(async () => {
    const runs = await runsOf(t.database(), scope);
    // Both were found in one look, so one run has both.
    expect(runs).toMatchObject([{ status: "succeeded" }]);
  });
  expect(sent.map(({ body }) => body)).toEqual([
    { lead: "Asha 97" },
    { lead: "Ravi " },
  ]);
});
