import type { Database } from "@z8x/adapters/postgres";
import {
  type JsonObject,
  type WorkflowDraft,
  workflowDraft,
} from "@z8x/core/contracts";
import { prepareVersion } from "@z8x/core/references";
import { nodes } from "@z8x/nodes";

/** `[id, type, settings]`. */
export type Step = [
  id: string,
  type: string,
  settings?: JsonObject,
  connection?: string,
];

/**
 * Publishes a workflow made of the real nodes. It starts with the step `order`,
 * and has the input `shop`. A line is `"a > b"`, or `"a:big > b"` for a branch.
 */
export async function publishReal(
  database: Database,
  workspaceId: string,
  steps: Step[],
  lines: string[],
  {
    name = "Bills",
    isPrivate = false,
    runName,
  }: {
    name?: string;
    isPrivate?: boolean;
    runName?: WorkflowDraft["runName"];
  } = {},
) {
  const start: Step = ["order", "webhook-trigger"];
  const draft = workflowDraft.parse({
    inputs: [{ name: "shop", label: "Shop", kind: "text", value: "Pune" }],
    steps: [start, ...steps].map(
      ([id, type, settings = {}, connectionId = null]) => ({
        id,
        name: id === "order" ? "Order" : `Step_${id}`,
        type,
        version: 1,
        settings,
        connectionId,
      }),
    ),
    lines: lines.map((line) => {
      const [from = "", to = ""] = line.split(" > ");
      const [id, branch = null] = from.split(":");
      return { from: id, to, branch };
    }),
    runName,
  });
  const { id: workflowId } = await database.workflow.create({
    data: { workspaceId, name, draft },
  });
  const { id: workflowVersionId } = await database.workflowVersion.create({
    data: {
      workspaceId,
      workflowId,
      number: 1,
      document: prepareVersion(draft, nodes),
      isPrivate,
    },
  });
  if (!isPrivate) {
    await database.workflow.update({
      where: { id: workflowId },
      data: { activeVersionId: workflowVersionId },
    });
  }
  return { workspaceId, workflowId, workflowVersionId, startNode: "order" };
}

/** What the trigger of `publishReal` gives for this many orders. */
export const orders = (count: number) =>
  Array.from({ length: count }, (_, at) => ({
    body: { number: at + 1 },
    headers: {},
    query: {},
  }));

/** A step that sends the number of each order to a web address of its own. */
export const post = (id: string): Step => [
  id,
  "http-request",
  {
    method: "POST",
    url: `https://${id}.test`,
    body: { number: "@<order.body.number>@", shop: "@<inputs.shop>@" },
  },
];

/** The number in what `post` sent. */
export const numberIn = ({ body }: { body?: unknown }) =>
  Number((body as { number: string }).number);
