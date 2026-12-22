import type { Adapters } from "../contracts/adapters";
import type { Connection } from "../contracts/connection-store";
import type { ItemOrigin, SavedError } from "../contracts/items";
import type { JsonObject } from "../contracts/json";
import type { ClaimedRun } from "../contracts/run-store";
import type {
  AnyNode,
  NodeResult,
  NodeTools,
  RunArgs,
} from "../node-format/define-node";
import {
  type Failure,
  failureOf,
  NodeError,
  PermanentError,
} from "../node-format/errors";
import { inputItems } from "../node-format/items";
import type { ReferenceSource } from "../references/resolve";
import { resolveSettings } from "../references/resolve";
import type { RunConnections } from "./connections";
import { type Extras, type Journal, noExtras } from "./journal";
import type { PlannedStep } from "./plan";
import { sendRequests } from "./request";
import { orAborted } from "./time";

/** A step that is ready to run, with the items that arrived at it. */
export interface ReadyStep extends PlannedStep {
  node: AnyNode;
  arriving: ItemOrigin[];
}

export interface GivenItem {
  data: JsonObject;
  /** Which arriving items it was made from. Never empty. */
  from: number[];
  branch: string | null;
}

export interface FailedCall {
  /** Which arriving item failed. */
  index: number;
  failure: Failure;
  message: string;
  settings: JsonObject | null;
}

export interface CallResult {
  given: GivenItem[];
  failed: FailedCall[];
  extras: Extras;
  outcome: "stop" | "wait" | "ask" | "split" | null;
}

/** What a call needs from the run it belongs to. */
export interface CallContext {
  adapters: Adapters;
  claim: ClaimedRun;
  journal: Journal;
  connections: RunConnections;
  references: ReferenceSource;
  /** Aborted when the run must let go of a node that is still busy. */
  cut: AbortSignal;
}

/**
 * Calls a node for some of the arriving items, and never throws for a mistake
 * of the node: every failure comes back with the items it belongs to. Renews a
 * sign-in once if the app refuses it.
 */
export async function callNode(
  step: ReadyStep,
  indexes: number[],
  context: CallContext,
): Promise<CallResult> {
  const result = await callOnce(step, indexes, context);
  const refused = result.failed.filter(
    ({ failure }) => failure.kind === "sign-in-expired",
  );
  const connectionId = step.step.connectionId;
  if (refused.length === 0 || !step.node.connection || !connectionId) {
    return result;
  }

  const failed = result.failed.filter((item) => !refused.includes(item));
  try {
    await orAborted(context.connections.renew(connectionId), context.cut);
  } catch (error) {
    if (context.cut.aborted) throw error;
    const failure = failureOf(error, "none");
    const message = messageOf(error);
    return {
      ...result,
      failed: [
        ...failed,
        ...refused.map((item) => ({ ...item, failure, message })),
      ],
    };
  }
  const again = await callOnce(
    step,
    refused.map(({ index }) => index),
    context,
  );
  return {
    given: [...result.given, ...again.given],
    failed: [...failed, ...again.failed],
    extras: addExtras(result.extras, again.extras),
    outcome: again.outcome ?? result.outcome,
  };
}

export function addExtras(a: Extras, b: Extras): Extras {
  return {
    remember: [...a.remember, ...b.remember],
    changes: [...a.changes, ...b.changes],
    costUsd: a.costUsd + b.costUsd,
  };
}

async function callOnce(
  { step, node, arriving }: ReadyStep,
  indexes: number[],
  context: CallContext,
): Promise<CallResult> {
  const { claim, connections, cut } = context;
  const failed: FailedCall[] = [];
  const fail = (index: number, error: unknown, settings: JsonObject | null) =>
    failed.push({
      index,
      failure: failureOf(error, node.sideEffect ?? "none"),
      message: messageOf(error),
      settings,
    });

  const ready: { index: number; settings: JsonObject; input: unknown }[] = [];
  for (const index of indexes) {
    let settings: JsonObject | null = null;
    try {
      settings = resolveSettings(
        node,
        step.settings,
        arriving[index] as ItemOrigin,
        context.references,
      );
      ready.push({ index, settings, input: checked(node, settings) });
    } catch (error) {
      fail(index, error, settings);
    }
  }
  const nothing: CallResult = {
    given: [],
    failed,
    extras: noExtras(),
    outcome: null,
  };
  if (ready.length === 0) return nothing;

  let result: NodeResult<JsonObject> & Partial<GivenExtras>;
  try {
    const connection = await connections.open(node, step.connectionId);
    const run = node.request ? sendRequests(node, node.request) : node.run;
    if (!run) throw new PermanentError(`“${node.name}” can only start a run`);
    const args: RunArgs<unknown, JsonObject> = {
      items: inputItems(
        ready.map(({ index, input }) => ({
          input,
          key: `${claim.runId}:${step.id}:${index}`,
        })),
      ),
      connection,
      tools: toolsFor(step.id, connection, context),
      resumed: null,
    };
    // An async function, so that a node that throws at once is caught here too.
    result = await orAborted((async () => run(args))(), cut);
  } catch (error) {
    if (cut.aborted) throw error;
    if (!(error instanceof NodeError)) {
      console.error(`The node “${node.type}” broke`, error);
    }
    for (const { index, settings } of ready) fail(index, error, settings);
    return nothing;
  }

  const given: GivenItem[] = [];
  const returned =
    result.outcome === undefined || result.outcome === "split"
      ? result.items
      : [];
  for (const item of returned) {
    const from = item.from.map((place) => ready[place]?.index ?? 0);
    if ("error" in item) {
      for (const [at, index] of from.entries()) {
        const place = item.from[at] ?? 0;
        fail(index, item.error, ready[place]?.settings ?? null);
      }
    } else {
      given.push({ data: item.data, from, branch: item.branch });
    }
  }
  return {
    given,
    failed,
    extras: {
      remember: result.remember ?? [],
      changes: result.changed ?? [],
      costUsd: result.costUsd ?? 0,
    },
    outcome: result.outcome ?? null,
  };
}

/** What a `paid` or `write` node may add to its result. */
interface GivenExtras {
  costUsd: number;
  changed: Extras["changes"];
}

function checked(node: AnyNode, settings: JsonObject): unknown {
  const input = node.input.safeParse(settings);
  if (input.success) return input.data;
  const problems = input.error.issues.map(({ path, message }) =>
    path.length > 0 ? `${path.join(".")}: ${message}` : message,
  );
  throw new PermanentError(
    `The settings are not right. ${problems.join(". ")}`,
  );
}

function toolsFor(
  stepId: string,
  connection: Connection | null,
  { adapters, claim, journal, cut }: CallContext,
): NodeTools {
  /** A node that the run has let go of must not reach the outside any more. */
  const allowed = async () => {
    cut.throwIfAborted();
    await journal.ensureHeld();
  };
  const notBuilt = async () => {
    throw new PermanentError("Files in steps are not built yet");
  };
  return {
    http: {
      send: async (request) => {
        await allowed();
        return adapters.http.send(request, connection);
      },
    },
    files: { read: notBuilt, save: notBuilt },
    code: {
      run: async (request) => {
        await allowed();
        return adapters.code.run(request);
      },
    },
    memory: {
      seen: (keys) =>
        adapters.memory.seen(
          {
            workspaceId: claim.workspaceId,
            workflowId: claim.workflowId,
            stepId,
          },
          keys,
        ),
    },
  };
}

const LONGEST_MESSAGE = 2_000;

function messageOf(error: unknown): string {
  const message = error instanceof Error ? error.message : String(error);
  return message.length > LONGEST_MESSAGE
    ? `${message.slice(0, LONGEST_MESSAGE)}…`
    : message;
}

export const savedError = ({ failure, message }: FailedCall): SavedError => ({
  kind: failure.kind,
  message,
});
