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
    lines: lines.map(lineOf),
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

/** What a step has that a person adds now. */
const newestOf = (type: string): number =>
  nodes.all.find((node) => node.type === type)?.version ?? 1;

/** Publishes other steps for it, as `[id, type, settings, name]`. */
export async function publishAgain(
  database: Database,
  { workspaceId, workflowId }: { workspaceId: string; workflowId: string },
  steps: [id: string, type: string, settings?: JsonObject, name?: string][],
  lines: string[],
) {
  const draft = workflowDraft.parse({
    inputs: [],
    steps: steps.map(([id, type, settings = {}, name = `Step_${id}`]) => ({
      ...{ id, name, type, version: newestOf(type), settings },
      connectionId: "a-login",
    })),
    lines: lines.map(lineOf),
  });
  const number =
    1 + (await database.workflowVersion.count({ where: { workflowId } }));
  const document = prepareVersion(draft, nodes);
  const { id: activeVersionId } = await database.workflowVersion.create({
    data: { workspaceId, workflowId, number, document },
  });
  await database.workflow.update({
    where: { id: workflowId },
    data: { activeVersionId },
  });
}

function lineOf(line: string) {
  const [from = "", to = ""] = line.split(" > ");
  const [id, branch = null] = from.split(":");
  return { from: id, to, branch };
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
