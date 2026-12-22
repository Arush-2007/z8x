import type { JsonObject } from "../contracts/json";
import type { PublishedWorkflow, WorkflowStep } from "../contracts/workflow";
import type { AnyNode } from "../node-format/define-node";
import type { NodeList } from "../node-format/node-list";
import { PublishError, resolveSettings } from "../references";
import { messageOf } from "./message";
import { nextTime } from "./schedule";

/** One `triggers` row, for one step that starts the workflow. */
export interface PublishedTrigger {
  startNode: string;
  type: string;
  version: number;
  /** With the workflow's own inputs filled in. */
  settings: JsonObject;
  /** Null unless it is a schedule. */
  nextRunAt: Date | null;
  /** Null unless it watches a resource. */
  watches: Watched | null;
}

export interface Watched {
  connectionId: string;
  /** The app the connection must be for. */
  app: string;
  resource: string;
}

/**
 * Works out the `triggers` rows of a version. Throws a `PublishError` when a
 * trigger could never start the workflow, such as a schedule nobody can read.
 */
export function triggersOf(
  document: PublishedWorkflow,
  nodes: NodeList,
  { timeZone, now }: { timeZone: string; now: Date },
): PublishedTrigger[] {
  const inputs = Object.fromEntries(
    document.inputs.map(({ name, value }) => [name, value]),
  );
  const problems: string[] = [];
  const triggers: PublishedTrigger[] = [];

  for (const step of document.steps) {
    const node = nodes.find(step.type, step.version);
    if (!node) {
      problems.push(
        `“${step.name}” uses the node “${step.type}” version ${step.version}, which does not exist.`,
      );
    }
    if (!node?.start) continue;

    const settings = resolveSettings(node, step.settings, [step.id, 0], {
      outputs: new Map(),
      inputs,
    });
    const input = node.input.safeParse(settings);
    if (!input.success) {
      for (const { path, message } of input.error.issues) {
        problems.push(
          path.length > 0
            ? `“${step.name}” has a wrong setting “${path.join(".")}”: ${message}`
            : `“${step.name}” has wrong settings: ${message}`,
        );
      }
      continue;
    }
    try {
      triggers.push({
        startNode: step.id,
        type: step.type,
        version: step.version,
        settings,
        ...startOf(node, step, input.data, { timeZone, now }),
      });
    } catch (error) {
      problems.push(`“${step.name}” cannot start: ${messageOf(error)}`);
    }
  }

  if (problems.length > 0) throw new PublishError(problems);
  return triggers;
}

function startOf(
  node: AnyNode,
  step: WorkflowStep,
  input: unknown,
  { timeZone, now }: { timeZone: string; now: Date },
): Pick<PublishedTrigger, "nextRunAt" | "watches"> {
  if (node.start?.kind === "schedule") {
    return {
      nextRunAt: nextTime(node.start.schedule(input), timeZone, now),
      watches: null,
    };
  }
  if (node.start?.kind === "check") {
    if (!step.connectionId || !node.connection) {
      throw new Error("it has no connection");
    }
    return {
      nextRunAt: null,
      watches: {
        connectionId: step.connectionId,
        app: node.connection.app,
        resource: node.start.resource(input),
      },
    };
  }
  return { nextRunAt: null, watches: null };
}
