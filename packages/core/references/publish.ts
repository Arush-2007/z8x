import type {
  PublishedWorkflow,
  WorkflowDraft,
  WorkflowStep,
} from "../contracts/workflow";
import type { AnyNode } from "../node-format/define-node";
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
 * Turns a draft into the document that a version stores. Checks that the lines
 * make sense and that every reference can find its item, and lists which later
 * steps use each step.
 */
export function prepareVersion(
  draft: WorkflowDraft,
  nodes: NodeList,
): PublishedWorkflow {
  const graph = new Graph(draft, nodes);
  const problems = new Set<string>();
  const usedBy = new Map<string, Set<string>>();

  for (const problem of graph.brokenLines()) problems.add(problem);

  for (const step of draft.steps) {
    const node = nodes.find(step.type, step.version);
    if (!node) {
      problems.add(
        `“${step.name}” uses the node “${step.type}” version ${step.version}, which does not exist.`,
      );
    }
    for (const name of node?.neverFilled ?? []) {
      if (referencesIn(step.settings[name]).length > 0) {
        problems.add(
          `“${step.name}” has a reference inside its setting “${name}”, which is never filled in. Put the reference in a setting of its own, and use that one there.`,
        );
      }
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
    private readonly draft: WorkflowDraft,
    private readonly nodes: NodeList,
  ) {
    const { steps, lines } = draft;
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

  /** Lines that could never be followed, or never stop being followed. */
  brokenLines(): string[] {
    const problems: string[] = [];
    for (const { from, to, branch } of this.draft.lines) {
      if (this.nodeOf(to)?.start) {
        problems.push(
          `“${this.nameOf(to)}” starts the workflow, so no line can lead into it.`,
        );
      }
      const node = this.nodeOf(from);
      if (!node) continue;
      const branches = this.branchesOf(from);
      if (branch === null ? branches.length > 0 : !branches.includes(branch)) {
        problems.push(
          branch === null
            ? `The line from “${this.nameOf(from)}” to “${this.nameOf(to)}” must say which branch it leaves by.`
            : `The line from “${this.nameOf(from)}” to “${this.nameOf(to)}” leaves by the branch “${branch}”, which does not exist.`,
        );
      }
    }
    for (const { id, name } of this.draft.steps) {
      const after = reach(id, this.after);
      if (!after.has(id)) continue;
      // Steps in one loop all give the same text, so it is reported once.
      const loop = this.draft.steps.filter(
        (step) => after.has(step.id) && reach(step.id, this.after).has(id),
      );
      problems.push(
        loop.length === 1
          ? `“${name}” is joined to itself, so it would never end.`
          : `${loop.map((step) => `“${step.name}”`).join(", ")} make a loop, so they would never end.`,
      );
    }
    return problems;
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
      const name = this.nameOf(merger);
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

  private nameOf(stepId: string): string {
    return this.steps.get(stepId)?.name ?? stepId;
  }

  private nodeOf(stepId: string): AnyNode | undefined {
    const step = this.steps.get(stepId);
    return step && this.nodes.find(step.type, step.version);
  }

  private itemsOf(stepId: string) {
    return this.nodeOf(stepId)?.items ?? "one";
  }

  private branchesOf(stepId: string): string[] {
    const branches = this.nodeOf(stepId)?.branches ?? [];
    return typeof branches === "function"
      ? branches(this.steps.get(stepId)?.settings ?? {})
      : branches;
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
