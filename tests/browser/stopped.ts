import { type Database, publishDraft } from "@z8x/adapters/postgres";
import type { JsonObject } from "@z8x/core/contracts";
import { nodes } from "@z8x/nodes";
import { addRun } from "./runs";
import type { Person } from "./settings";
import { addWorkflow, type DraftStep, draftOf } from "./setup";

const send = (id: string, name: string): DraftStep => [
  id,
  "http-request",
  name,
  { method: "POST", url: `https://${id}.test`, body: { to: "@<order.body>@" } },
];

/** A form's answer starts it. It sends an application, and later a follow-up. */
export const applying = ({ followUp = "FOLLOW_UP", apply = "apply" } = {}) =>
  draftOf(
    [
      ["order", "webhook-trigger", "ORDER"],
      send(apply, "SEND_APPLICATION"),
      send("follow", followUp),
    ],
    [`order > ${apply}`, `${apply} > follow`],
  );

/** A published workflow that stopped after too many failures. */
export async function addStopped(
  database: Database,
  person: Person,
  name?: string,
) {
  const added = await addWorkflow(database, person, applying(), name);
  const { workspaceId, workflowId } = added;
  const answer = await publishDraft(database, added, { revision: 0, nodes });
  if (answer?.result !== "published") throw new Error(JSON.stringify(answer));
  const { activeVersionId } = await database.workflow.update({
    where: { id: workflowId },
    data: { pausedAt: new Date(), pauseReason: "failures" },
  });
  const workflow = {
    workspaceId,
    workflowId,
    workflowVersionId: activeVersionId ?? "",
    startNode: "order",
  };
  return {
    ...added,
    /** A run that has sent its application and waits before the follow-up. */
    async addHalfway(): Promise<string> {
      const startedAt = new Date(Date.now() - 60_000);
      const id = await addRun(database, workflow, [event("Asha")], {
        status: "waiting",
        startedAt,
        wakeAt: new Date(Date.now() + 3_600_000),
      });
      await database.runStep.create({
        data: {
          workspaceId,
          runId: id,
          nodeId: "apply",
          status: "succeeded",
          output: { kind: "full", items: [{}] },
          startedAt,
          finishedAt: startedAt,
        },
      });
      return id;
    },
    /** An event that arrived while the workflow was stopped. */
    addEvent: (from: string) =>
      addRun(database, workflow, [event(from)], {
        status: "kept",
        keptBecause: "failures",
      }),
    /** Saves a changed draft, as another tab of the editor would. */
    correct: (draft: ReturnType<typeof applying>) =>
      database.workflow.update({
        where: { id: workflowId },
        data: { draft, draftRevision: { increment: 1 } },
      }),
  };
}

const event = (name: string): JsonObject => ({
  body: { name },
  headers: {},
  query: {},
});
