import type { StepProgress } from "@z8x/adapters/postgres";
import { publishedWorkflow } from "@z8x/core/contracts";
import { expect, test } from "vitest";
import { stepStates } from "./step-states";

/** `check` sends each item to `yes` or to `no`, and `last` comes after both. */
const document = publishedWorkflow.parse({
  inputs: [],
  steps: ["begin", "check", "yes", "no", "last", "elsewhere"].map((id) => ({
    id,
    name: id,
    type: "test",
    version: 1,
    settings: {},
  })),
  lines: [
    { from: "begin", to: "check" },
    { from: "check", to: "yes", branch: "true" },
    { from: "check", to: "no", branch: "false" },
    { from: "yes", to: "last" },
    { from: "no", to: "last" },
  ],
  usedBy: {},
});

const row = (
  stepId: string,
  status: StepProgress["status"],
  error: StepProgress["error"] = null,
): StepProgress => ({
  stepId,
  status,
  error,
  attempts: 1,
  startedAt: null,
  finishedAt: null,
  sent: 0,
  unsure: 0,
});
const failure = { kind: "permanent", message: "No" } as const;

type Run = Parameters<typeof stepStates>[1];
const states = (
  status: Run["status"],
  steps: StepProgress[],
  inFlight: Run["inFlight"] = null,
) =>
  Object.fromEntries(
    stepStates(document, {
      status,
      startStepId: "begin",
      inFlight,
      steps,
      parts: { all: 0, open: 0, failed: 0 },
    }),
  );

test("before the first save, the step after the trigger is the one that runs", () => {
  expect(states("queued", [])).toEqual({
    begin: "success",
    check: "initial",
    yes: "initial",
    no: "initial",
    last: "initial",
  });
  expect(states("running", [])).toMatchObject({
    begin: "success",
    check: "loading",
    yes: "initial",
  });
});

test("the first step that is not done runs, after a skipped one too", () => {
  const checked = row("check", "succeeded");
  expect(states("running", [checked, row("yes", "skipped")])).toMatchObject({
    check: "success",
    yes: "skipped",
    no: "loading",
    last: "initial",
  });
  expect(
    states("running", [
      checked,
      row("yes", "skipped"),
      row("no", "succeeded"),
      row("last", "succeeded"),
    ]),
  ).toMatchObject({ no: "success", last: "success" });
});

test("a step that is being sent runs, whatever its rows say", () => {
  const inFlight = { stepId: "yes", itemIndexes: [0] };
  const steps = [row("check", "succeeded"), row("yes", null)];
  expect(states("running", steps, inFlight).yes).toBe("loading");
  expect(states("running", steps).yes).toBe("loading");
});

test("a step that waits for a retry or a person waits, and nothing runs", () => {
  const steps = [row("check", "waiting", { ...failure, kind: "temporary" })];
  for (const status of ["queued", "paused"] as const) {
    expect(states(status, steps)).toMatchObject({
      check: "waiting",
      yes: "initial",
    });
  }
  expect(states("running", steps).check).toBe("loading");
});

test("failed items show as an error, although the run goes on", () => {
  const steps = [row("check", "succeeded", failure)];
  expect(states("running", steps)).toMatchObject({
    check: "error",
    yes: "loading",
  });
  expect(states("failed", [row("check", "failed", failure)])).toMatchObject({
    check: "error",
    yes: "initial",
  });
});

test("nothing waits or runs once the run is over", () => {
  const inFlight = { stepId: "yes", itemIndexes: [0] };
  for (const error of [null, { ...failure, kind: "unknown" } as const]) {
    const steps = [row("check", "succeeded"), row("yes", null, error)];
    expect(states("paused", steps).yes).toBe("waiting");
    expect(states("stopped", steps, inFlight)).toEqual({
      begin: "success",
      check: "success",
      yes: "error",
      no: "initial",
      last: "initial",
    });
  }
});
