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
  /**
   * Whether it saved by which way out each item left, such as True or False.
   * Null while it is over with none of its items.
   */
  hasWaysOut: boolean | null;
}

export interface RunTrace {
  /** The trigger that started the run, or the split step it continues from. */
  startStepId: string;
  steps: StepTrace[];
  /** What was done before the split, if a split made this run. */
  earlier?: {
    /** The trigger that started the first run of all. */
    startStepId: string;
    /** The steps of the parent run and its own parents, with the split among them. */
    steps: StepTrace[];
  } | null;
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
 * word. A step to come may only use a result that was saved in full, and only
 * follow what is done by a way out that it had then.
 */
export function checkMove(
  run: RunTrace,
  from: PublishedWorkflow,
  to: PublishedWorkflow,
): MoveAnswer {
  const before = stepsOf(from);
  const now = stepsOf(to);
  const nameOf = (id: string) =>
    `“${(before.get(id) ?? now.get(id))?.name ?? id}”`;
  const refuse = (reason: string): MoveAnswer => ({ canMove: false, reason });

  const startStepId = run.earlier?.startStepId ?? run.startStepId;
  const start = now.get(startStepId);
  if (!start) {
    return refuse(`Started by ${nameOf(startStepId)}, which no longer exists.`);
  }
  if (!isSameNode(before.get(startStepId), start)) {
    return refuse(
      `Started by ${nameOf(startStepId)}, which is another kind of step now.`,
    );
  }

  const planBefore = planOf(from, startStepId);
  const planNow = planOf(to, startStepId);
  // Other paths of the parent run are its own business.
  const leadingHere = stepsBefore(run.startStepId, planBefore);
  const steps = [
    ...(run.earlier?.steps.filter(({ stepId }) => leadingHere.has(stepId)) ??
      []),
    ...run.steps,
  ];
  for (const { stepId, state } of steps) {
    // It got nothing to do, so nobody misses it.
    if (state === "skipped" && !planNow.has(stepId)) continue;
    const passed = `${placeOf(state)} ${nameOf(stepId)}`;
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

  const states = new Map(steps.map((step) => [step.stepId, step.state]));
  const planLeft = planOf(to, run.startStepId);
  const isToCome = (id: string) =>
    id !== run.startStepId &&
    planLeft.has(id) &&
    (states.get(id) ?? "begun") === "begun";
  for (const { stepId, state, hasWaysOut } of steps) {
    // What a half-done step has saved leaves with the rest, once that is done too.
    if (state === "skipped" || hasWaysOut === null) continue;
    // A setting can give a step ways out, or take them away. A line for the other
    // kind would get nothing, or also what had failed.
    const leavesBefore = waysOutOf(from, stepId);
    const isStrange = to.lines.some(
      (line) =>
        line.from === stepId &&
        isToCome(line.to) &&
        (line.branch !== null) !== hasWaysOut &&
        !leavesBefore.has(line.branch),
    );
    if (isStrange) {
      return refuse(
        `${placeOf(state)} ${nameOf(stepId)}, which has other ways out now.`,
      );
    }
  }
  for (const { stepId, state, isWhole } of steps) {
    // The run holds its own item of the split.
    if (state !== "done" || isWhole || stepId === run.startStepId) continue;
    const user = to.usedBy[stepId]?.find(isToCome);
    if (user === undefined) continue;
    return refuse(
      `“${now.get(user)?.name}” now uses what ${nameOf(stepId)} gave, and only a part of that was saved.`,
    );
  }

  return {
    canMove: true,
    toCome: [...planLeft.values()]
      .filter(({ step }) => isToCome(step.id))
      .map(({ step: { id, name } }) => ({ name, isBegun: states.has(id) })),
    tooLate: steps.flatMap(({ stepId, state }) => {
      const step = now.get(stepId);
      return state === "done" &&
        step &&
        !hasSameSettings(before.get(stepId), step)
        ? [step.name]
        : [];
    }),
  };
}

const placeOf = (state: StepTrace["state"]) =>
  state === "begun" ? "In the middle of" : "Already past";

const stepsOf = ({ steps }: PublishedWorkflow) =>
  new Map(steps.map((step) => [step.id, step]));

/** The ways that the lines after this step leave by. Null takes every item. */
const waysOutOf = ({ lines }: PublishedWorkflow, stepId: string) =>
  new Set(
    lines.filter(({ from }) => from === stepId).map(({ branch }) => branch),
  );

const planOf = (workflow: PublishedWorkflow, startStepId: string) =>
  new Map(
    planRun(workflow, startStepId).map((planned) => [planned.step.id, planned]),
  );

/** The step itself, and everything that leads to it. */
function stepsBefore(
  stepId: string,
  plan: ReadonlyMap<string, PlannedStep>,
): Set<string> {
  const found = new Set([stepId]);
  for (const id of found)
    for (const { from } of plan.get(id)?.incoming ?? []) found.add(from);
  return found;
}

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
