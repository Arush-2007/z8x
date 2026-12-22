import type { ItemBranches, ItemOrigin } from "../contracts/items";
import type { PublishedWorkflow, WorkflowStep } from "../contracts/workflow";
import type { StepOutput } from "../references/resolve";

export interface PlannedStep {
  step: WorkflowStep;
  /** The lines that lead into it, from steps that are part of this run. */
  incoming: { from: string; branch: string | null }[];
  /** The branches its lines leave by. Null is a line that takes every item. */
  leavesBy: Set<string | null>;
}

/** A step's result in memory, with the branch each item left by. */
export interface RunOutput extends StepOutput {
  branches: ItemBranches | null;
}

/**
 * The steps that this start leads to, each one after everything that leads into
 * it. The order depends only on the document, so it is the same after a restart.
 */
export function planRun(
  { steps, lines }: PublishedWorkflow,
  startStepId: string,
): PlannedStep[] {
  const byId = new Map(
    steps.map((step): [string, PlannedStep] => [
      step.id,
      { step, incoming: [], leavesBy: new Set() },
    ]),
  );
  const next = new Map<string, Set<string>>();
  for (const { from, to } of lines) {
    next.set(from, (next.get(from) ?? new Set()).add(to));
  }

  const reached = new Set([startStepId]);
  for (const id of reached)
    for (const to of next.get(id) ?? []) reached.add(to);

  for (const { from, to, branch } of lines) {
    if (!reached.has(from)) continue;
    const incoming = byId.get(to)?.incoming;
    // The same line drawn twice still brings its items once.
    if (
      incoming?.some((line) => line.from === from && line.branch === branch)
    ) {
      continue;
    }
    incoming?.push({ from, branch });
    byId.get(from)?.leavesBy.add(branch);
  }

  const order: PlannedStep[] = [];
  const done = new Set<string>();
  const missing = new Map(
    [...reached].map((id) => [
      id,
      new Set(byId.get(id)?.incoming.map(({ from }) => from)).size,
    ]),
  );
  const ready = [startStepId];
  for (let id = ready.shift(); id !== undefined; id = ready.shift()) {
    const planned = byId.get(id);
    if (!planned) throw new Error(`The workflow has no step “${id}”`);
    order.push(planned);
    done.add(id);
    for (const to of next.get(id) ?? []) {
      const left = (missing.get(to) ?? 0) - 1;
      missing.set(to, left);
      if (left === 0) ready.push(to);
    }
  }
  if (done.size < reached.size) throw new Error("The workflow has a loop");
  return order;
}

/** The items that the lines into a step bring, in a fixed order. */
export function arrivingItems(
  { incoming }: PlannedStep,
  outputs: ReadonlyMap<string, RunOutput>,
): ItemOrigin[] {
  return incoming.flatMap(({ from, branch }) => {
    const output = outputs.get(from);
    if (!output) return [];
    return output.origins.flatMap((_origin, index): ItemOrigin[] =>
      branch === null || output.branches?.[index] === branch
        ? [[from, index]]
        : [],
    );
  });
}

/** Whether an item of this step went as far as the lines go. */
export function reachedAnEnd(
  { leavesBy }: PlannedStep,
  { origins, branches }: RunOutput,
): boolean {
  if (leavesBy.has(null)) return false;
  return origins.some(
    (_origin, index) => !leavesBy.has(branches?.[index] ?? null),
  );
}
