import {
  type Database,
  saveWorkflowVersion,
  triggerStore,
} from "@z8x/adapters/postgres";
import type {
  Adapters,
  Json,
  JsonObject,
  Loop,
  LoopContext,
} from "@z8x/core/contracts";
import { workflowDraft } from "@z8x/core/contracts";
import {
  type AnyNode,
  type CheckArgs,
  type CheckResult,
  defineNode,
  type NodeList,
  nodeList,
  z,
} from "@z8x/core/node-format";
import { prepareVersion } from "@z8x/core/references";
import { startTriggerLoop } from "@z8x/core/triggers";
import { nodes as realNodes } from "@z8x/nodes";
import { onTestFinished, vi } from "vitest";

/** What the watched sheets hold: sheet, then tab, then cell, such as `B2`. */
export type Sheets = Record<string, Record<string, Record<string, Json>>>;

/** What only a screen needs. */
const picture = { description: "Only for tests", icon: "circle" };

export const scheduleNode = defineNode({
  type: "test-schedule",
  version: 1,
  name: "Test schedule",
  ...picture,
  input: z.object({ cron: z.string(), timeZone: z.string().optional() }),
  output: z.object({ time: z.string() }),
  start: { kind: "schedule", schedule: (input) => input },
});

type SheetInput = { sheet: string; tab: string };
type SheetOutput = { row: string; cells: JsonObject };

/** Watches tabs of the sheets, and starts once for each row that changed. */
export function sheetNode(
  look: (args: CheckArgs<SheetInput>) => Sheets | Promise<Sheets>,
  problem?: () => string | undefined,
): AnyNode {
  return defineNode({
    type: "test-sheet",
    version: 1,
    name: "Test sheet",
    ...picture,
    connection: { app: "google" },
    input: z.object({ sheet: z.string(), tab: z.string() }),
    output: z.object({
      row: z.string(),
      cells: z.record(z.string(), z.json()),
    }),
    start: {
      kind: "check",
      resource: ({ sheet }) => `test-sheet:${sheet}`,
      async check(args): Promise<CheckResult<SheetOutput>> {
        const sheets = await look(args);
        const seen: Record<string, JsonObject> = {};
        const last = (args.snapshot ?? {}) as Record<string, JsonObject>;
        const found: CheckResult<SheetOutput>["found"] = [];
        for (const { id, input } of args.watchers) {
          const cells = sheets[input.sheet]?.[input.tab] ?? {};
          seen[input.tab] = cells;
          const before = last[input.tab];
          if (!before) continue;
          const changed = Object.entries(cells).filter(
            ([cell, value]) => before[cell] !== value,
          );
          const rows = Map.groupBy(changed, ([cell]) =>
            cell.replace(/\D/g, ""),
          );
          for (const [row, entries] of rows) {
            found.push({
              watcherId: id,
              key: JSON.stringify([input.tab, entries]),
              items: [{ row, cells: Object.fromEntries(entries) }],
              changes: entries.map(([cell, value]) => ({
                resource: args.resource,
                place: `${input.tab}!${cell}`,
                value,
              })),
            });
          }
        }
        return { snapshot: seen, found, problem: problem?.() };
      },
    },
  });
}

export const testNodes = (sheet: AnyNode = sheetNode(() => ({}))): NodeList =>
  nodeList({
    "google-form": realNodes.all.filter(({ type }) => type === "google-form"),
    "test-schedule": scheduleNode,
    "test-sheet": sheet,
  });

export interface Step {
  type: string;
  /** The first one, unless a test says otherwise. */
  version?: number;
  settings?: JsonObject;
  connectionId?: string;
}

export interface Scope {
  workspaceId: string;
  workflowId: string;
}

export async function makeWorkspace(db: Database, data = {}): Promise<string> {
  const { id } = await db.workspace.create({ data: { name: "Test", ...data } });
  return id;
}

export async function makeConnection(
  db: Database,
  workspaceId: string,
  app = "google",
): Promise<string> {
  const { id } = await db.connection.create({
    data: {
      workspaceId,
      app,
      name: "Test",
      encryptedData: new Uint8Array([1]),
      lockedKey: new Uint8Array([2]),
      masterKeyVersion: "1",
    },
  });
  return id;
}

/** Publishes a workflow. The keys of `steps` are the ids of the steps. */
export async function publish(
  db: Database,
  { workspaceId, workflowId }: { workspaceId: string; workflowId?: string },
  steps: Record<string, Step>,
  options: {
    isPrivate?: boolean;
    inputs?: JsonObject[];
    lines?: { from: string; to: string; branch?: string }[];
    nodes?: NodeList;
  } = {},
): Promise<Scope & { versionId: string }> {
  const nodes = options.nodes ?? testNodes();
  const draft = workflowDraft.parse({
    inputs: options.inputs ?? [],
    lines: options.lines ?? [],
    steps: Object.entries(steps).map(([id, step]) => ({
      settings: {},
      version: 1,
      ...step,
      id,
      name: id,
    })),
  });
  const id =
    workflowId ??
    (await db.workflow.create({ data: { workspaceId, name: "Test", draft } }))
      .id;
  const saved = await saveWorkflowVersion(db, {
    workspaceId,
    workflowId: id,
    document: prepareVersion(draft, nodes),
    isPrivate: options.isPrivate ?? false,
    nodes,
  });
  if (!saved) throw new Error("The workflow was not found");
  return { workspaceId, workflowId: id, versionId: saved.id };
}

export const runsOf = (db: Database, { workflowId }: { workflowId: string }) =>
  db.run.findMany({ where: { workflowId }, orderBy: { createdAt: "asc" } });

let workers = 0;

/** Starts a trigger loop on the test's database, and stops it afterwards. */
export function startLoop(
  db: Database,
  nodes: NodeList,
  others: Partial<Adapters> = {},
): Loop & { workerId: string } {
  const workerId = `worker-${++workers}`;
  const adapters = {
    triggers: triggerStore(db),
    connections: {
      read: async (_workspaceId: string, ids: string[]) =>
        new Map(ids.map((id) => [id, { id, app: "google", sealed: {} }])),
    },
    keys: { open: async () => JSON.stringify({ token: "good" }) },
    http: {
      send: async () => {
        throw new Error("No test calls an app");
      },
    },
    ...others,
  } as unknown as Adapters;
  const context: LoopContext = { adapters, nodes, workerId };
  const loop = startTriggerLoop(context);
  onTestFinished(async () => {
    loop.stop();
    await loop.finished;
  });
  return { ...loop, workerId };
}

/** Tries again until it passes. */
export const eventually = <T>(check: () => Promise<T>) =>
  vi.waitFor(check, { timeout: 8_000, interval: 50 });

/** Makes a watched resource due, and waits until a worker has looked at it. */
export async function lookNow(db: Database, resource: string) {
  const due = new Date(Date.now() - 60_000);
  const asked = await db.check.updateMany({
    where: { resource },
    data: { nextCheckAt: due },
  });
  if (asked.count === 0) throw new Error(`Nothing watches ${resource}`);
  await eventually(async () => {
    const { nextCheckAt } = await db.check.findFirstOrThrow({
      where: { resource },
    });
    if (nextCheckAt <= due) throw new Error("Nobody has looked yet");
  });
}
