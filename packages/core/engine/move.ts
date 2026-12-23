import type { PublishedWorkflow, WorkflowStep } from "../contracts/workflow";
import { sameJson } from "../triggers/own-changes";
import { type PlannedStep, planRun } from "./plan";

/** How far a run is with one step, without the data. */
export interface StepTrace {
  stepId: string;
  /** `begun`: it waits, or only some of its items were sent. */
  state: "begun" | "done" | "skipped";
  /** False when only a sample of what it gave was saved. */
  isWhole: boolean;
}

export type MoveAnswer =
  | {
      canMove: true;
      /** What the run still does, in order. Some of it may be skipped. */
      toCome: { name: string; isBegun: boolean }[];
      /** Steps that were changed, but the run had already done them. */
      tooLate: string[];
    }
  /** Where the run is and what is wrong, for the person who has to decide. */
  | { canMove: false; reason: string };

/**
 * Whether a run that is halfway can go on with another version of its workflow.
 *
 * The engine never repeats a step that is done, and takes everything else from
 * the version that the run points to. So what lies behind the run must be the
 * same in both versions, or something would be sent twice or left out without a
 * word. And a step to come may only use a result that was saved in full.
 */
export function checkMove(
  run: { startStepId: string; steps: StepTrace[] },
  from: PublishedWorkflow,
  to: PublishedWorkflow,
): MoveAnswer {
  const before = stepsOf(from);
  const now = stepsOf(to);
  const nameOf = (id: string) =>
    `“${(before.get(id) ?? now.get(id))?.name ?? id}”`;
  const refuse = (reason: string): MoveAnswer => ({ canMove: false, reason });

  const start = now.get(run.startStepId);
  if (!start) {
    return refuse(
      `Started by ${nameOf(run.startStepId)}, which no longer exists.`,
    );
  }
  if (!isSameNode(before.get(run.startStepId), start)) {
    return refuse(
      `Started by ${nameOf(run.startStepId)}, which is another kind of step now.`,
    );
  }

  const planBefore = planOf(from, run.startStepId);
  const planNow = planOf(to, run.startStepId);
  for (const { stepId, state } of run.steps) {
    // It got nothing to do, so nobody misses it.
    if (state === "skipped" && !planNow.has(stepId)) continue;
    const passed = `${state === "begun" ? "In the middle of" : "Already past"} ${nameOf(stepId)}`;
    const step = now.get(stepId);
    if (!step) return refuse(`${passed}, which no longer exists.`);
    if (!isSameNode(before.get(stepId), step)) {
      return refuse(`${passed}, which is another kind of step now.`);
    }
    // The items of a half-done list are known by their places, and those follow
    // the order of the lines.
    const isInOrder = state === "begun";
    const lines = linesInto(planNow.get(stepId), isInOrder);
    if (lines !== linesInto(planBefore.get(stepId), isInOrder)) {
      return refuse(`${passed}, and the lines that lead to it have changed.`);
    }
  }

  const states = new Map(run.steps.map((step) => [step.stepId, step.state]));
  const isToCome = (id: string) =>
    id !== run.startStepId &&
    planNow.has(id) &&
    (states.get(id) ?? "begun") === "begun";
  for (const { stepId, state, isWhole } of run.steps) {
    if (state !== "done" || isWhole) continue;
    const user = to.usedBy[stepId]?.find(isToCome);
    if (user === undefined) continue;
    return refuse(
      `“${now.get(user)?.name}” now uses what ${nameOf(stepId)} gave, and only a part of that was saved.`,
    );
  }

  return {
    canMove: true,
    toCome: [...planNow.values()]
      .filter(({ step }) => isToCome(step.id))
      .map(({ step: { id, name } }) => ({ name, isBegun: states.has(id) })),
    tooLate: run.steps.flatMap(({ stepId, state }) => {
      const step = now.get(stepId);
      return state === "done" &&
        step &&
        !hasSameSettings(before.get(stepId), step)
        ? [step.name]
        : [];
    }),
  };
}

const stepsOf = ({ steps }: PublishedWorkflow) =>
  new Map(steps.map((step) => [step.id, step]));

const planOf = (workflow: PublishedWorkflow, startStepId: string) =>
  new Map(
    planRun(workflow, startStepId).map((planned) => [planned.step.id, planned]),
  );

const isSameNode = (a: WorkflowStep | undefined, b: WorkflowStep) =>
  a?.type === b.type && a.version === b.version;

const hasSameSettings = (a: WorkflowStep | undefined, b: WorkflowStep) =>
  a?.connectionId === b.connectionId && sameJson(a.settings, b.settings);

/** The lines into a step as a text that can be compared. */
function linesInto(planned: PlannedStep | undefined, isInOrder: boolean) {
  const lines = planned?.incoming.map(({ from, branch }) =>
    JSON.stringify([from, branch]),
  );
  return JSON.stringify(isInOrder ? lines : lines?.toSorted());
}
