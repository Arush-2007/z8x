import type { Adapters } from "../contracts/adapters";
import type {
  Connection,
  SealedConnection,
} from "../contracts/connection-store";
import type { Json, JsonObject } from "../contracts/json";
import type {
  ClaimedCheck,
  OwnChange,
  SavedTrigger,
  WantedRun,
} from "../contracts/trigger-store";
import { limits } from "../limits";
import type { AnyNode, CheckResult } from "../node-format/define-node";
import { PermanentError, SignInExpiredError } from "../node-format/errors";
import type { NodeList } from "../node-format/node-list";
import { duplicateKey } from "./duplicate-key";
import { depthOfStart, sameJson } from "./own-changes";

/**
 * A little more than the time since the last look, because an app may show a
 * change some time after it was made.
 */
const OWN_CHANGES_MARGIN_MS = 60_000;

type Tools = Pick<Adapters, "triggers" | "connections" | "keys" | "http">;

/** The triggers of one node, which share one snapshot. */
interface Watchers {
  node: AnyNode;
  triggers: SavedTrigger[];
}

interface Found {
  trigger: SavedTrigger;
  event: CheckResult<JsonObject>["found"][number];
}

/**
 * Looks at a watched resource once, for every trigger that watches it. Returns
 * what was seen and the runs to start, and saves nothing itself.
 *
 * Different nodes, or versions of one, may watch the same resource. Each reads
 * its own kind of snapshot, so they are kept side by side, by type and version.
 */
export async function look(
  check: ClaimedCheck,
  adapters: Tools,
  nodes: NodeList,
): Promise<{
  snapshot: Json | undefined;
  runs: WantedRun[];
  stoppedLoops: string[];
}> {
  const call = await nodeCaller(check, adapters);
  const before = (check.snapshot ?? {}) as JsonObject;
  const after: JsonObject = {};
  const found: Found[] = [];

  for (const [key, { node, triggers }] of groupByNode(check.watchers, nodes)) {
    const last = before[key] ?? null;
    const result = await call(node, triggers, last);
    after[key] = result.snapshot;
    // The first look only records what is there.
    if (last === null) continue;
    for (const event of result.found) {
      const trigger = triggers.find(({ id }) => id === event.watcherId);
      if (!trigger) continue;
      const items = event.items.map((item) => node.output.parse(item));
      found.push({ trigger, event: { ...event, items } });
    }
  }

  // Read after the look, so that a workflow's change that was seen is known.
  const recent = await ownChanges(
    check,
    found.flatMap(({ event }) => event.changes.map(({ place }) => place)),
    adapters,
  );
  return {
    snapshot: sameJson(before, after) ? undefined : after,
    ...(await runsFor(found, recent, check.claimedAt)),
  };
}

function groupByNode(
  watchers: SavedTrigger[],
  nodes: NodeList,
): Map<string, Watchers> {
  const groups = new Map<string, Watchers>();
  for (const trigger of watchers) {
    const key = `${trigger.type}@${trigger.version}`;
    const node = nodes.find(trigger.type, trigger.version);
    if (!node) throw new PermanentError(`The node ${key} does not exist`);
    const group = groups.get(key) ?? { node, triggers: [] };
    group.triggers.push(trigger);
    groups.set(key, group);
  }
  return groups;
}

type CallNode = (
  node: AnyNode,
  triggers: SavedTrigger[],
  snapshot: Json,
) => Promise<CheckResult<JsonObject>>;

/** Opens the connection once for the whole look, and renews it when refused. */
async function nodeCaller(
  { workspaceId, connectionId, resource }: ClaimedCheck,
  { connections, keys, http }: Tools,
): Promise<CallNode> {
  const saved = await connections.read(workspaceId, [connectionId]);
  const sealed = saved.get(connectionId);
  if (!sealed) throw new PermanentError("The connection no longer exists");

  const open = async ({ id, app, sealed }: SealedConnection) => ({
    id,
    app,
    secrets: JSON.parse(await keys.open(workspaceId, sealed)),
  });
  let connection: Connection = await open(sealed);

  return async (node, triggers, snapshot) => {
    const { start } = node;
    if (start?.kind !== "check") {
      throw new PermanentError(`“${node.name}” does not watch anything`);
    }
    const watchers = triggers.map(({ id, settings }) => ({
      id,
      input: node.input.parse(settings),
    }));
    const check = () =>
      start.check({
        resource,
        watchers,
        snapshot,
        connection,
        tools: { http: { send: (request) => http.send(request, connection) } },
      });
    try {
      return await check();
    } catch (error) {
      if (!(error instanceof SignInExpiredError)) throw error;
      connection = await open(await connections.refresh(workspaceId, sealed));
      return check();
    }
  };
}

async function ownChanges(
  { workspaceId, resource, lookedAt, claimedAt }: ClaimedCheck,
  places: string[],
  { triggers }: Tools,
): Promise<Map<string, OwnChange[]>> {
  if (places.length === 0) return new Map();
  const since = (lookedAt ?? claimedAt).getTime() - OWN_CHANGES_MARGIN_MS;
  return Map.groupBy(
    await triggers.ownChanges({
      workspaceId,
      resource,
      places: [...new Set(places)],
      since: new Date(since),
    }),
    ({ place }) => place,
  );
}

/**
 * One run for each trigger, with everything this look found for it.
 *
 * The time of the look is part of the key. What was seen is saved together with
 * the runs, so no change is found twice, and a cell that goes back to an earlier
 * value is a new event although its node gives it the same key.
 */
async function runsFor(
  found: Found[],
  recent: ReadonlyMap<string, OwnChange[]>,
  lookedAt: Date,
): Promise<{ runs: WantedRun[]; stoppedLoops: string[] }> {
  const stoppedLoops = new Set<string>();
  const wanted = new Map<
    string,
    { items: JsonObject[]; keys: string[]; depth: number }
  >();
  for (const { trigger, event } of found) {
    const depth = depthOfStart(trigger.workflowId, event.changes, recent);
    if (depth === null) continue;
    if (depth > limits.roundsOfWorkflowsStartingWorkflows) {
      console.warn(
        `Trigger ${trigger.id} did not start: workflows have started each other ${depth} times`,
      );
      stoppedLoops.add(trigger.id);
      continue;
    }
    const run = wanted.get(trigger.id) ?? { items: [], keys: [], depth: 0 };
    run.items.push(...event.items);
    run.keys.push(event.key);
    run.depth = Math.max(run.depth, depth);
    wanted.set(trigger.id, run);
  }
  const runs = await Promise.all(
    [...wanted].map(async ([triggerId, { items, keys, depth }]) => ({
      triggerId,
      items,
      duplicateKey: await duplicateKey(triggerId, [
        lookedAt.toISOString(),
        ...keys,
      ]),
      depth,
    })),
  );
  return { runs, stoppedLoops: [...stoppedLoops] };
}
