import type { Adapters } from "../contracts/adapters";
import type { Connection } from "../contracts/connection-store";
import type { HttpRequest, HttpResponse } from "../contracts/http-client";
import type { ItemOrigin, SavedError } from "../contracts/items";
import type { JsonObject } from "../contracts/json";
import type { ClaimedRun, RunPause } from "../contracts/run-store";
import type {
  AnyNode,
  NodeResult,
  NodeTools,
  Resumed,
  RunArgs,
} from "../node-format/define-node";
import {
  type Failure,
  failureOf,
  NoAnswerError,
  NodeError,
  PermanentError,
  TemporaryError,
} from "../node-format/errors";
import { inputItems } from "../node-format/items";
import type { ReferenceSource } from "../references/resolve";
import { resolveSettings } from "../references/resolve";
import type { RunConnections } from "./connections";
import { type Extras, type Journal, noExtras } from "./journal";
import type { PlannedStep } from "./plan";
import { question } from "./question";
import { isRefusal, sendRequests } from "./request";
import { orAborted, sleep } from "./time";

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
  /** The run ends here, because there is nothing to do. */
  isStop: boolean;
  /** The step goes on later, and is then called again with everything. */
  pause: RunPause | null;
}

/** What a call needs from the run it belongs to. */
export interface CallContext {
  adapters: Adapters;
  claim: ClaimedRun;
  journal: Journal;
  connections: RunConnections;
  references: ReferenceSource;
  /** The workspace's own. */
  timeZone: string;
  /** Aborted when the run must let go of a node that is still busy. */
  cut: AbortSignal;
  /** Aborted when the worker shuts down. */
  stopping: AbortSignal;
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
  resumed: Resumed | null = null,
): Promise<CallResult> {
  const result = await callOnce(step, indexes, context, resumed);
  const refused = result.failed.filter(
    ({ failure }) => failure.kind === "sign-in-expired",
  );
  const connectionId = step.step.connectionId;
  if (refused.length === 0 || !step.node.connection || !connectionId) {
    return result;
  }

  const failed = result.failed.filter((item) => !refused.includes(item));
  try {
    await orAborted(
      beforeSending(() => context.connections.renew(connectionId)),
      context.cut,
    );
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
    resumed,
  );
  return {
    given: [...result.given, ...again.given],
    failed: [...failed, ...again.failed],
    extras: addExtras(result.extras, again.extras),
    isStop: again.isStop || result.isStop,
    pause: again.pause ?? result.pause,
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
  resumed: Resumed | null,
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
    isStop: false,
    pause: null,
  };
  if (ready.length === 0) return nothing;

  const requests = new CallRequests();
  let result: NodeResult<JsonObject> & Partial<GivenExtras>;
  let pause: RunPause | null;
  try {
    const connection = await beforeSending(() =>
      connections.open(node, step.connectionId),
    );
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
      tools: toolsFor(step, node, connection, requests, context),
      resumed,
    };
    // An async function, so that a node that throws at once is caught here too.
    result = await orAborted((async () => run(args))(), cut);
    pause = pauseFor(result, step.id, node);
  } catch (error) {
    if (cut.aborted) throw error;
    if (!(error instanceof NodeError)) {
      console.error(`The node “${node.type}” broke`, error);
    }
    // The node gave up at the first failure, while others may still be on their
    // way. What became of them decides whether the group can be sent again.
    requests.close();
    const isUnsure =
      node.sideEffect === "write" &&
      mayHaveArrived(error, await orAborted(requests.outcomes(), cut));
    const reason = isUnsure
      ? new NoAnswerError(
          `The step broke while it was sending, so some items may have arrived. ${messageOf(error)}`,
        )
      : error;
    for (const { index, settings } of ready) fail(index, reason, settings);
    return nothing;
  } finally {
    requests.close();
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
    isStop: result.outcome === "stop",
    pause,
  };
}

/**
 * How the run waits for what the node asked for. Throws if a node asks for
 * something that it may not, or that could never end.
 */
function pauseFor(
  result: NodeResult<JsonObject>,
  stepId: string,
  node: AnyNode,
): RunPause | null {
  const { outcome } = result;
  if (outcome === undefined || outcome === "stop") return null;
  const refuse = (why: string) =>
    new PermanentError(`“${node.name}” ${why}, which is a mistake in the node`);
  if (outcome === "split") {
    if (node.splits) return null;
    throw refuse("splits the run without saying that it `splits`");
  }
  // Part of a list may have been sent already, and the rest would never be.
  if (node.sideEffect === "write") throw refuse("sends something and waits");
  const until = outcome === "wait" ? result.until : result.expiresAt;
  if (!(until instanceof Date) || Number.isNaN(until.getTime())) {
    throw refuse("waits for a time that does not exist");
  }
  if (outcome === "wait") return { status: "waiting", wakeAt: until };
  const content = question.safeParse(result.content);
  if (!content.success) throw refuse("asks something that no page can show");
  return {
    status: "waiting",
    ask: { stepId, content: content.data, expiresAt: until },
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

/**
 * Our own services failed, such as the database, before the node was called. So
 * nothing was sent, and trying again may work.
 */
async function beforeSending<Value>(work: () => Promise<Value>) {
  try {
    return await work();
  } catch (error) {
    if (error instanceof NodeError) throw error;
    throw new TemporaryError(messageOf(error));
  }
}

/**
 * What one call of a node sent. When a `write` throws, its error speaks for one
 * request at most, and says nothing about the others in the same group.
 */
class CallRequests {
  private readonly sent: Promise<"accepted" | "refused">[] = [];
  private isClosed = false;

  /** From now on, the call may not start any more requests. */
  close() {
    this.isClosed = true;
  }

  refuseIfClosed() {
    if (this.isClosed) {
      throw new PermanentError("This step is over, so it cannot send any more");
    }
  }

  async send(
    request: HttpRequest,
    work: () => Promise<HttpResponse>,
  ): Promise<HttpResponse> {
    this.refuseIfClosed();
    const answer = work();
    if (request.method !== "GET") {
      this.sent.push(answer.then(outcomeOf, outcomeOfError));
    }
    return answer;
  }

  /** What became of everything that was sent. */
  async outcomes(): Promise<("accepted" | "refused")[]> {
    return Promise.all(this.sent);
  }
}

/** Whether something may have arrived that the node's error does not speak for. */
function mayHaveArrived(
  error: unknown,
  outcomes: ("accepted" | "refused")[],
): boolean {
  // After a single request, only the node can read the answer: some apps answer
  // 200 and say in the text that they did nothing.
  if (error instanceof NodeError && outcomes.length <= 1) return false;
  return outcomes.includes("accepted");
}

const outcomeOf = ({ status }: HttpResponse) =>
  isRefusal(status) ? "refused" : "accepted";

/** Without a clear refusal, the request may have been accepted. */
const outcomeOfError = (error: unknown) =>
  error instanceof NodeError && failureOf(error, "write").kind !== "unknown"
    ? "refused"
    : "accepted";

function toolsFor(
  { id: stepId, connectionId }: ReadyStep["step"],
  node: AnyNode,
  opened: Connection | null,
  requests: CallRequests,
  context: CallContext,
): NodeTools {
  const { adapters, claim, connections, journal, timeZone } = context;
  const { cut, stopping } = context;
  let connection = opened;
  let renewal: Promise<Connection> | null = null;
  /** A node that the run has let go of must not reach the outside any more. */
  const allowed = async () => {
    cut.throwIfAborted();
    await journal.ensureHeld();
  };
  /** Only the login that was chosen for this step: the node cannot name one. */
  const renewLogin = async (): Promise<Connection> => {
    await allowed();
    requests.refuseIfClosed();
    if (!connection || !connectionId) {
      throw new PermanentError("This step has no login that could be renewed");
    }
    try {
      const renewed = await beforeSending(async () => {
        await connections.renew(connectionId);
        return connections.open(node, connectionId);
      });
      connection = renewed ?? connection;
      return connection;
    } catch (error) {
      // About the renewal. A node would take it for a doubt about what it sent.
      throw error instanceof NoAnswerError
        ? new TemporaryError(error.message)
        : error;
    }
  };
  const notBuilt = async () => {
    throw new PermanentError("Files in steps are not built yet");
  };
  return {
    http: {
      send: async (request) => {
        await allowed();
        return requests.send(request, () =>
          adapters.http.send(request, connection),
        );
      },
    },
    files: { read: notBuilt, save: notBuilt },
    code: {
      run: async (request) => {
        await allowed();
        return adapters.code.run(request);
      },
    },
    halfway: {
      renewLogin: () => {
        renewal ??= renewLogin().catch((error) => {
          // The next one who asks may have more luck.
          renewal = null;
          throw error;
        });
        return renewal;
      },
      wait: async (ms) => {
        await sleep(ms, AbortSignal.any([stopping, cut]));
        cut.throwIfAborted();
        return !stopping.aborted;
      },
    },
    memory: {
      seen: (keys) =>
        beforeSending(() =>
          adapters.memory.seen(
            {
              workspaceId: claim.workspaceId,
              workflowId: claim.workflowId,
              stepId,
              runId: claim.runId,
            },
            keys,
          ),
        ),
    },
    // A copy of a workflow has steps with the same ids.
    stepId: `${claim.workflowId}:${stepId}`,
    timeZone,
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
