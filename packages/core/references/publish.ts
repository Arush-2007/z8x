import { nameOfApp } from "../connections/logins";
import type {
  PublishedWorkflow,
  WorkflowDraft,
  WorkflowStep,
} from "../contracts/workflow";
import { limits, type Plan, planNames, plansToChoose } from "../limits";
import type { AnyNode } from "../node-format/define-node";
import type { NodeList } from "../node-format/node-list";
import { checkSettings } from "./check-settings";
import { INPUTS, type Reference, referencesIn, textsIn } from "./reference";
import { isStepName } from "./step-names";

/** Why a workflow cannot be published, in words for the person who built it. */
export class PublishError extends Error {
  override name = "PublishError";
  constructor(readonly problems: string[]) {
    super(problems.join("\n"));
  }
}

/** Something wrong with a draft, in words for the person who builds it. */
export interface DraftProblem {
  /** Null when it is about the workflow as a whole. */
  stepId: string | null;
  /** Where in the step's settings, such as `cases.0.value`, or null. */
  setting: string | null;
  /** `never-runs` is only a warning. Every other kind stops the publishing. */
  kind: "setting" | "reference" | "connection" | "plan" | "line" | "never-runs";
  message: string;
}

export const stopsPublishing = ({ kind }: DraftProblem): boolean =>
  kind !== "never-runs";

export interface DraftCheck {
  problems: DraftProblem[];
  /** The ways out of each step, by step id. Empty for a step with one way out. */
  branches: Record<string, { id: string; name: string }[]>;
}

/** The connections that the workspace has, by id, and what each one allows. */
export type KnownConnections = ReadonlyMap<
  string,
  { app: string; scopes: string[] }
>;

/**
 * Finds everything wrong with a draft, also while it is far from ready. Without
 * `connections`, it does not look whether the chosen ones exist, and without a
 * `plan`, not whether the workspace may use every node.
 */
export function checkDraft(
  draft: WorkflowDraft,
  nodes: NodeList,
  connections?: KnownConnections,
  plan?: Plan,
): DraftCheck {
  const graph = new Graph(draft, nodes);
  return {
    problems: problemsIn(draft, graph, connections, plan),
    branches: Object.fromEntries(
      draft.steps.map(({ id }) => [id, graph.namedBranchesOf(id)]),
    ),
  };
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
  const problems = problemsIn(draft, new Graph(draft, nodes)).filter(
    stopsPublishing,
  );
  if (problems.length > 0) {
    throw new PublishError([
      ...new Set(problems.map(({ message }) => message)),
    ]);
  }

  const usedBy = new Map<string, Set<string>>();
  for (const step of draft.steps) {
    for (const { stepId } of referencesIn(step.settings)) {
      if (stepId === INPUTS) continue;
      usedBy.set(stepId, (usedBy.get(stepId) ?? new Set()).add(step.id));
    }
  }
  return {
    ...draft,
    usedBy: Object.fromEntries(
      [...usedBy].map(([stepId, users]) => [stepId, [...users]]),
    ),
  };
}

function problemsIn(
  draft: WorkflowDraft,
  graph: Graph,
  connections?: KnownConnections,
  plan?: Plan,
): DraftProblem[] {
  const problems = [
    ...graph.brokenLines(),
    ...graph.linesAroundSplits(),
    ...wrongNames(draft),
    ...wrongRunName(draft),
    ...draft.steps.flatMap((step) => [
      ...planProblems(step, graph.nodeOf(step.id), plan),
      ...connectionProblems(step, graph.nodeOf(step.id), connections),
      ...problemsOf(step, draft, graph),
    ]),
    ...graph.neverReached().map(
      ({ id, name }): DraftProblem => ({
        stepId: id,
        setting: null,
        kind: "never-runs",
        message: `“${name}” never runs, because no trigger leads to it.`,
      }),
    ),
  ];
  // The same line drawn twice, or a reference repeated in one text, is one problem.
  return [
    ...new Map(
      problems.map((problem) => [JSON.stringify(problem), problem]),
    ).values(),
  ];
}

/** References are shown with names, so two equal names could not be told apart. */
function wrongNames({ steps }: WorkflowDraft): DraftProblem[] {
  const seen = new Set<string>();
  return steps.flatMap(({ id, name }): DraftProblem[] => {
    const isRepeated = seen.has(name);
    seen.add(name);
    if (!isRepeated && isStepName(name)) return [];
    const message = isRepeated
      ? `Two steps have the name “${name}”. Give each its own name.`
      : `“${name}” cannot be the name of a step. Use only letters, digits and _.`;
    return [{ stepId: id, setting: null, kind: "setting", message }];
  });
}

/** Its step was deleted, so no run would ever have the value. */
function wrongRunName({ steps, runName }: WorkflowDraft): DraftProblem[] {
  if (!runName || steps.some(({ id }) => id === runName.stepId)) return [];
  const message =
    "The value that names each run comes from a step that no longer exists. Open “Name each run” in the menu at the top right and choose another one.";
  return [{ stepId: null, setting: null, kind: "setting", message }];
}

function planProblems(
  { id, name }: WorkflowStep,
  node: AnyNode | undefined,
  plan?: Plan,
): DraftProblem[] {
  if (!node?.usesAi || !plan || limits.hasAiSteps[plan]) return [];
  const others = plansToChoose
    .filter((other) => limits.hasAiSteps[other])
    .map((other) => `“${planNames[other]}”`)
    .join(" and ");
  const message = `“${name}” uses AI, which is not in your plan “${planNames[plan]}”. It is in ${others}. You find the plans in Settings.`;
  return [{ stepId: id, setting: null, kind: "plan", message }];
}

function connectionProblems(
  { id, name, connectionId }: WorkflowStep,
  node: AnyNode | undefined,
  connections?: KnownConnections,
): DraftProblem[] {
  if (!node?.connection) return [];
  const { app, optional, scopes = [] } = node.connection;
  const problem = (message: string): DraftProblem[] => [
    { stepId: id, setting: null, kind: "connection", message },
  ];
  if (connectionId === null) {
    return optional
      ? []
      : problem(`“${name}” needs a login for ${nameOfApp(app)}. Choose one.`);
  }
  if (!connections) return [];
  const found = connections.get(connectionId);
  if (!found) {
    return problem(
      `“${name}” uses a login that no longer exists. Choose another one.`,
    );
  }
  if (found.app !== app) {
    return problem(
      `The login of “${name}” is for ${nameOfApp(found.app)}, not for ${nameOfApp(app)}. Choose another one.`,
    );
  }
  return scopes.every((scope: string) => found.scopes.includes(scope))
    ? []
    : problem(
        `The ${nameOfApp(app)} account of “${name}” has not allowed all that this step does. Open the step and press “Allow”.`,
      );
}

function problemsOf(
  step: WorkflowStep,
  draft: WorkflowDraft,
  graph: Graph,
): DraftProblem[] {
  const problems: DraftProblem[] = [];
  const add = (
    kind: DraftProblem["kind"],
    setting: string | null,
    message: string,
  ) => problems.push({ stepId: step.id, setting, kind, message });

  const node = graph.nodeOf(step.id);
  if (!node) {
    add(
      "setting",
      null,
      `“${step.name}” uses the node “${step.type}” version ${step.version}, which does not exist.`,
    );
  }
  for (const name of node?.neverFilled ?? []) {
    if (referencesIn(step.settings[name]).length > 0) {
      add(
        "reference",
        name,
        `“${step.name}” has a reference inside its setting “${name}”, which is never filled in. Put the reference in a setting of its own, and use that one there.`,
      );
    }
  }
  for (const { place, text } of textsIn(step.settings)) {
    for (const reference of referencesIn(text)) {
      const problem = problemWith(reference, step, draft, graph);
      if (problem) add("reference", place, problem);
    }
  }
  for (const { setting, message } of node
    ? checkSettings(node, step.settings)
    : []) {
    // The same words as for a trigger, whose settings are checked once more
    // with the workflow's own inputs filled in.
    add(
      "setting",
      setting,
      setting === null
        ? `“${step.name}” has wrong settings: ${message}`
        : `“${step.name}” has a wrong setting “${setting}”: ${message}`,
    );
  }
  return problems;
}

function problemWith(
  { stepId, path }: Reference,
  user: WorkflowStep,
  { inputs }: WorkflowDraft,
  graph: Graph,
): string | null {
  if (stepId !== INPUTS) return graph.problemWith(stepId, user);
  const known = inputs.some(
    ({ name }) => path === name || path.startsWith(`${name}.`),
  );
  return known
    ? null
    : `“${user.name}” uses the workflow input “${path}”, which does not exist.`;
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
  brokenLines(): DraftProblem[] {
    const problems: DraftProblem[] = [];
    const add = (stepId: string, message: string) =>
      problems.push({ stepId, setting: null, kind: "line", message });
    for (const { from, to, branch } of this.draft.lines) {
      if (this.nodeOf(to)?.start) {
        add(
          to,
          `“${this.nameOf(to)}” starts the workflow, so no line can lead into it.`,
        );
      }
      const node = this.nodeOf(from);
      if (!node) continue;
      const branches = this.branchesOf(from);
      if (branch === null ? branches.length > 0 : !branches.includes(branch)) {
        add(
          from,
          branch === null
            ? `The line from “${this.nameOf(from)}” to “${this.nameOf(to)}” must say which branch it leaves by.`
            : `The line from “${this.nameOf(from)}” to “${this.nameOf(to)}” leaves by the branch “${branch}”, which does not exist.`,
        );
      }
    }
    const inLoop = new Set<string>();
    for (const { id, name } of this.draft.steps) {
      if (inLoop.has(id)) continue;
      const after = reach(id, this.after);
      if (!after.has(id)) continue;
      // The loop is everything that comes both after this step and before it.
      const before = reach(id, this.before);
      const loop = this.draft.steps.filter(
        (step) => after.has(step.id) && before.has(step.id),
      );
      for (const step of loop) inLoop.add(step.id);
      add(
        id,
        loop.length === 1
          ? `“${name}” is joined to itself, so it would never end.`
          : `${loop.map((step) => `“${step.name}”`).join(", ")} make a loop, so they would never end.`,
      );
    }
    return problems;
  }

  /**
   * What comes after a split happens in runs of their own. They know nothing of
   * other paths, so an item from one could never arrive. Another trigger may lead
   * there, because its runs never come past the split.
   */
  linesAroundSplits(): DraftProblem[] {
    return this.draft.steps.flatMap(({ id: splitId, name }) => {
      if (!this.nodeOf(splitId)?.splits) return [];
      const after = reach(splitId, this.after);
      const starts = this.startsOf(splitId);
      return this.draft.lines
        .filter(
          ({ from, to }) =>
            after.has(to) &&
            from !== splitId &&
            !after.has(from) &&
            [...this.startsOf(from)].some((id) => starts.has(id)),
        )
        .map(
          ({ from, to }): DraftProblem => ({
            stepId: to,
            setting: null,
            kind: "line",
            message: `“${this.nameOf(to)}” comes after “${name}”, which goes on in a run of its own for each item. So nothing can arrive there from “${this.nameOf(from)}”. Remove that line, or put “${this.nameOf(from)}” before “${name}”.`,
          }),
        );
    });
  }

  /** The steps that no trigger leads to. */
  neverReached(): WorkflowStep[] {
    const reached = new Set<string>();
    for (const { id } of this.draft.steps) {
      if (!this.nodeOf(id)?.start || reached.has(id)) continue;
      reached.add(id);
      for (const after of reach(id, this.after)) reached.add(after);
    }
    return this.draft.steps.filter(({ id }) => !reached.has(id));
  }

  /** The ways out of a step, with what people call them. */
  namedBranchesOf(stepId: string): { id: string; name: string }[] {
    const settings = this.steps.get(stepId)?.settings ?? {};
    const names = this.nodeOf(stepId)?.branchNames?.(settings) ?? {};
    return this.branchesOf(stepId).map((id) => ({ id, name: names[id] ?? id }));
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

  nodeOf(stepId: string): AnyNode | undefined {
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
