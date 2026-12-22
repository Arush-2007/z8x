import type { RunProgress, StepProgress } from "@z8x/adapters/postgres";
import type { PublishedWorkflow } from "@z8x/core/contracts";
import { planRun } from "@z8x/core/engine";
import type { StepState } from "../editor/step-states";
import { isOver } from "./words";

/**
 * The state of each step that this run can reach, in the order they run. No row
 * says that a step is running now, so that is worked out: it is the one that is
 * being sent, or else the first that is not done, because the engine takes one
 * step at a time in this same order.
 */
export function stepStates(
  document: PublishedWorkflow,
  run: Pick<RunProgress, "status" | "startStepId" | "inFlight" | "steps">,
): Map<string, StepState> {
  const isRunOver = isOver(run.status);
  const progress = new Map(run.steps.map((step) => [step.stepId, step]));
  const states = new Map(
    planRun(document, run.startStepId).map(({ step }): [string, StepState] => [
      step.id,
      // The trigger has no row. It is done as soon as there is a run.
      step.id === run.startStepId
        ? "success"
        : stateOf(progress.get(step.id), isRunOver),
    ]),
  );
  if (run.status === "running") {
    const now =
      run.inFlight?.stepId ??
      [...states].find(([, state]) => isOpen(state))?.[0];
    if (now !== undefined && states.has(now)) states.set(now, "loading");
  }
  return states;
}

const isOpen = (state: StepState) => state === "initial" || state === "waiting";

function stateOf(
  step: StepProgress | undefined,
  isRunOver: boolean,
): StepState {
  switch (step?.status) {
    case undefined:
      return "initial";
    case "succeeded":
      return step.error ? "error" : "success";
    case "failed":
      return "error";
    case "skipped":
      return "skipped";
    default:
      // It waits for a retry or a person, or only some of its items were sent.
      // Nothing waits any more once the run is over, and the rest is never sent.
      return isRunOver ? "error" : "waiting";
  }
}
