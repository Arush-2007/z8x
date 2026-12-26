import type { WorkflowDraft } from "@z8x/core/contracts";
import { inOrder } from "../editor/lib/earlier-steps";

type Workflow = Pick<WorkflowDraft, "steps" | "lines">;

/** A step of the list, with the steps that only one of its branches leads to. */
export interface TreeStep {
  id: string;
  /** In the order of the node. Empty for a node without branches. */
  branches: { id: string; steps: TreeStep[] }[];
}

/**
 * The steps in the order they run. What only one branch leads to stands under that
 * branch, also inside another one. What several lead to stands after them.
 */
export function stepTree(
  workflow: Workflow,
  /** The ids of the branches of a step, in their order. */
  branchesOf: (stepId: string) => string[],
): TreeStep[] {
  const { lines } = workflow;
  const order = inOrder(workflow).map(({ id }) => id);
  const starts = order.filter((id) => !lines.some(({ to }) => to === id));

  /** Everything that some start still leads to without this branch. */
  const reachedWithout = (stepId: string, branch: string) => {
    const reached = new Set(starts);
    // A set also visits what is added to it on the way.
    for (const id of reached) {
      for (const line of lines) {
        if (line.from !== id) continue;
        if (id === stepId && line.branch === branch) continue;
        reached.add(line.to);
      }
    }
    return reached;
  };

  /** The branches that a step stands under. The last one is the innermost. */
  const under = new Map(
    order.map((id) => [id, [] as { stepId: string; branch: string }[]]),
  );
  for (const stepId of order) {
    for (const branch of branchesOf(stepId)) {
      const reached = reachedWithout(stepId, branch);
      for (const id of order) {
        if (!reached.has(id)) under.get(id)?.push({ stepId, branch });
      }
    }
  }

  const stepsUnder = (parent: { stepId: string; branch: string } | null) =>
    order.flatMap((id): TreeStep[] => {
      const inner = under.get(id)?.at(-1) ?? null;
      const isHere =
        inner?.stepId === parent?.stepId && inner?.branch === parent?.branch;
      if (!isHere) return [];
      const branches = branchesOf(id).map((branch) => ({
        id: branch,
        steps: stepsUnder({ stepId: id, branch }),
      }));
      return [{ id, branches }];
    });
  return stepsUnder(null);
}

/** The branches to open to see a step, by the step that has them. */
export function wayTo(tree: TreeStep[], stepId: string): Map<string, string> {
  for (const step of tree) {
    if (step.id === stepId) return new Map();
    for (const branch of step.branches) {
      if (!hasStep(branch.steps, stepId)) continue;
      return new Map([[step.id, branch.id], ...wayTo(branch.steps, stepId)]);
    }
  }
  return new Map();
}

const hasStep = (steps: TreeStep[], stepId: string): boolean =>
  steps.some(
    ({ id, branches }) =>
      id === stepId || branches.some(({ steps }) => hasStep(steps, stepId)),
  );
