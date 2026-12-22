import type {
  PublishedWorkflow,
  WorkflowDraft,
  WorkflowStep,
} from "../contracts/workflow";
import type { NodeList } from "../node-format/node-list";
import { INPUTS, referencesIn } from "./reference";

/** Why a workflow cannot be published, in words for the person who built it. */
export class PublishError extends Error {
  override name = "PublishError";
  constructor(readonly problems: string[]) {
    super(problems.join("\n"));
  }
}

/**
 * Turns a draft into the document that a version stores. Checks that every
 * reference can find its item, and lists which later steps use each step.
 */
export function prepareVersion(
  draft: WorkflowDraft,
  nodes: NodeList,
): PublishedWorkflow {
  const graph = new Graph(draft, nodes);
  const problems = new Set<string>();
  const usedBy = new Map<string, Set<string>>();

  for (const step of draft.steps) {
    if (!nodes.find(step.type, step.version)) {
      problems.add(
        `“${step.name}” uses the node “${step.type}” version ${step.version}, which does not exist.`,
      );
    }
    for (const { stepId, path } of referencesIn(step.settings)) {
      if (stepId === INPUTS) {
        const known = draft.inputs.some(
          ({ name }) => path === name || path.startsWith(`${name}.`),
        );
        if (!known) {
          problems.add(
            `“${step.name}” uses the workflow input “${path}”, which does not exist.`,
          );
        }
        continue;
      }
      const problem = graph.problemWith(stepId, step);
      if (problem) problems.add(problem);
      usedBy.set(stepId, (usedBy.get(stepId) ?? new Set()).add(step.id));
    }
  }

  if (problems.size > 0) throw new PublishError([...problems]);
  return {
    ...draft,
    usedBy: Object.fromEntries(
      [...usedBy].map(([stepId, users]) => [stepId, [...users]]),
    ),
  };
}

class Graph {
  private readonly steps: Map<string, WorkflowStep>;
  private readonly before = new Map<string, string[]>();
  private readonly after = new Map<string, string[]>();

  constructor(
    { steps, lines }: WorkflowDraft,
    private readonly nodes: NodeList,
  ) {
    this.steps = new Map(steps.map((step) => [step.id, step]));
    for (const { id } of steps) {
      this.before.set(id, []);
      this.after.set(id, []);
    }
    for (const { from, to } of lines) {
      this.before.get(to)?.push(from);
      this.after.get(from)?.push(to);
    }
  }

  /** Why `user` cannot refer to the step `sourceId`, or null if it can. */
  problemWith(sourceId: string, user: WorkflowStep): string | null {
    const source = this.steps.get(sourceId);
    if (!source) {
      return `“${user.name}” uses a step that no longer exists (${sourceId}).`;
    }
    const beforeUser = reach(user.id, this.before);
    if (!beforeUser.has(sourceId)) {
      return `“${user.name}” uses “${source.name}”, which does not run before it.`;
    }
    if (this.canBeMissed(sourceId, user.id)) {
      return `“${user.name}” uses “${source.name}”, but it can also be reached without it, so there may be no value to use.`;
    }
    const merger = [...reach(sourceId, this.after)].find(
      (id) => beforeUser.has(id) && this.itemsOf(id) === "merged",
    );
    if (merger && this.mayGiveMany(sourceId)) {
      const name = this.steps.get(merger)?.name;
      return `“${user.name}” uses “${source.name}”, but “${name}” makes one item out of many in between, so there is no single item to use. Use “${name}” instead.`;
    }
    return null;
  }

  /** Whether some way from a start to the user leads around the source. */
  private canBeMissed(sourceId: string, userId: string): boolean {
    return this.startsOf(userId, sourceId).size > 0;
  }

  /** The steps with nothing before them that lead to this one. */
  private startsOf(stepId: string, except?: string): Set<string> {
    const before = reach(stepId, this.before, except).add(stepId);
    return new Set(
      [...before].filter((id) => this.before.get(id)?.length === 0),
    );
  }

  private itemsOf(stepId: string) {
    const step = this.steps.get(stepId);
    return step && (this.nodes.find(step.type, step.version)?.items ?? "one");
  }

  /** Whether a step may give more than one item in a run. */
  private mayGiveMany(stepId: string): boolean {
    const seen = new Set<string>();
    const toVisit = [stepId];
    for (let id = toVisit.pop(); id !== undefined; id = toVisit.pop()) {
      if (seen.has(id) || this.itemsOf(id) === "merged") continue;
      seen.add(id);
      const before = this.before.get(id) ?? [];
      if (this.itemsOf(id) === "many" || this.canArriveTogether(before)) {
        return true;
      }
      toVisit.push(...before);
    }
    return false;
  }

  /** Lines from the same start can all bring items. Two triggers never do. */
  private canArriveTogether(stepIds: string[]): boolean {
    const starts = stepIds.flatMap((id) => [...this.startsOf(id)]);
    return new Set(starts).size < starts.length;
  }
}

/** Every step that can be reached from one step, never passing `except`. */
function reach(
  from: string,
  next: ReadonlyMap<string, string[]>,
  except?: string,
): Set<string> {
  const reached = new Set<string>();
  const toVisit = [...(next.get(from) ?? [])];
  for (let id = toVisit.pop(); id !== undefined; id = toVisit.pop()) {
    if (id === except || reached.has(id)) continue;
    reached.add(id);
    toVisit.push(...(next.get(id) ?? []));
  }
  return reached;
}
