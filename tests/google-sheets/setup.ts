import {
  type AnyNode,
  inputItems,
  type NodeResult,
  type NodeTools,
} from "@z8x/core/node-format";
import { nodes } from "@z8x/nodes";
import type { FakeGoogle } from "./fake-google";

export const SHEET = "1AbCdEfGhIjKlMnOpQrStUvWxYz0123456789-_AbCdE";
export const RESOURCE = `google-sheets:${SHEET}`;

export const connection = {
  id: "connection-1",
  app: "google",
  secrets: { access_token: "token" },
};

export function nodeOf(type: string): AnyNode {
  const node = nodes.find(type, 1);
  if (!node) throw new Error(`There is no node ${type}`);
  return node;
}

/** What the engine gives to a step that is halfway. Tests replace it. */
export const halfway = (google: FakeGoogle): NodeTools["halfway"] => ({
  renewLogin: async () => ({
    ...connection,
    secrets: { access_token: google.token ?? "token" },
  }),
  wait: (ms) => new Promise((resolve) => setTimeout(resolve, ms, true)),
});

type Done = NodeResult<Record<string, unknown>> & {
  changed?: { place: string; value: unknown }[];
};

/** Runs a Sheets node on some items, as the engine does. */
export const run = (type: string, google: FakeGoogle, ...settings: object[]) =>
  runAs("workflow-1:step-1", type, google, ...settings);

/** The same with one of the actions of the node for sheets. */
export const act = (
  google: FakeGoogle,
  action: string,
  ...settings: object[]
) =>
  run("google-sheets", google, ...settings.map((one) => ({ action, ...one })));

/** The same for one of several steps. */
export const runAs = (
  stepId: string,
  type: string,
  google: FakeGoogle,
  ...settings: object[]
) => runWith({ stepId }, type, google, ...settings);

/** The same with other tools. */
export async function runWith(
  tools: Partial<NodeTools>,
  type: string,
  google: FakeGoogle,
  ...settings: object[]
) {
  const node = nodeOf(type);
  if (!node.run) throw new Error(`${type} is no action`);
  const result = (await node.run({
    items: inputItems(
      settings.map((one, index) => ({
        input: node.input.parse({ spreadsheetId: SHEET, sheetId: 0, ...one }),
        key: `key-${index}`,
      })),
    ),
    connection,
    tools: {
      http: google,
      halfway: halfway(google),
      stepId: "workflow-1:step-1",
      timeZone: "Asia/Kolkata",
      ...tools,
    } as unknown as NodeTools,
    resumed: null,
  })) as Done;
  if (result.outcome) throw new Error("It stopped");
  const given = result.items.flatMap((item) => ("data" in item ? item : []));
  return {
    given,
    data: given.map(({ data }) => data),
    failed: result.items.flatMap((item) => ("error" in item ? item : [])),
    changed: Object.fromEntries(
      (result.changed ?? []).map(({ place, value }) => [place, value]),
    ),
  };
}

export interface Looked {
  snapshot: never;
  problem?: string;
  /** By watcher: what happened to which row. */
  found: Record<string, string[]>;
  changes: { resource: string; place: string; value: unknown }[];
  items: Record<string, unknown>[];
}

/** Looks once, with one trigger for each entry of `watchers`. */
export async function look(
  google: FakeGoogle,
  watchers: Record<string, object>,
  snapshot: unknown = null,
): Promise<Looked> {
  const node = nodeOf("google-sheets-trigger");
  if (node.start?.kind !== "check") throw new Error("It does not look");
  const result = await node.start.check({
    resource: RESOURCE,
    watchers: Object.entries(watchers).map(([id, one]) => ({
      id,
      input: node.input.parse({ spreadsheetId: SHEET, sheetId: 0, ...one }),
    })),
    snapshot: snapshot as never,
    connection,
    tools: { http: google },
  });
  const found: Record<string, string[]> = {};
  for (const { watcherId, items } of result.found) {
    for (const { change, rowNumber, changedColumns } of items) {
      const which = change === "added" ? "" : ` ${changedColumns.join(", ")}`;
      const seen = found[watcherId] ?? [];
      found[watcherId] = [...seen, `${change} ${rowNumber}${which}`];
    }
  }
  return {
    // As Postgres gives it back.
    snapshot: JSON.parse(JSON.stringify(result.snapshot)) as never,
    problem: result.problem,
    found,
    changes: result.found.flatMap(({ changes }) => changes),
    items: result.found.flatMap(({ items }) => items),
  };
}
