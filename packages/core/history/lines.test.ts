import { expect, test } from "vitest";
import {
  type HistoryRun,
  type HistoryStep,
  publishedWorkflow,
  WHOLE_STEP,
} from "../contracts";
import { draftLines } from "./lines";

const workflow = publishedWorkflow.parse({
  inputs: [],
  steps: ["start", "send"].map((id) => ({
    id,
    name: id,
    type: id,
    version: 1,
    settings: {},
  })),
  lines: [{ from: "start", to: "send" }],
  usedBy: {},
});
const createdAt = new Date("2026-12-01T09:00:00Z");
const finishedAt = new Date("2026-12-01T09:05:00Z");

const row = (itemIndex: number, more: Partial<HistoryStep>): HistoryStep => ({
  runId: "run",
  stepId: "send",
  itemIndex,
  status: "succeeded",
  origins: itemIndex === WHOLE_STEP ? [] : [[["start", itemIndex]]],
  branches: null,
  error: null,
  startedAt: createdAt,
  finishedAt,
  waitedFor: null,
  file: null,
  isAnswerLost: false,
  hasFilledSettings: false,
  ...more,
});
const failed = (itemIndex: number, message = `No ${itemIndex}`) =>
  row(itemIndex, {
    status: "failed",
    origins: null,
    error: { kind: "permanent", message },
  });

/** The lines of the step `send`, after three items arrived there. */
function sendLines(steps: HistoryStep[], more: Partial<HistoryRun> = {}) {
  const run: HistoryRun = {
    seen: "1",
    hasEnded: true,
    finishedAt,
    createdAt,
    version: 1,
    lineVersion: 1,
    firstVersion: null,
    movedAt: null,
    workflow,
    startStepId: "start",
    started: 3,
    split: null,
    steps,
    isNamed: false,
    written: [],
    ...more,
  };
  return draftLines(run, workflow)
    .lines.filter(({ stepId }) => stepId === "send")
    .map(({ place, status, error }) => [place, status, error]);
}

test("a step that failed as a whole has a line only if no item says why", () => {
  const all = failed(WHOLE_STEP, "3 of 3 items failed");
  expect(sendLines([all, failed(0), failed(1), failed(2)])).toEqual([
    [0, "failed", "No 0"],
    [1, "failed", "No 1"],
    [2, "failed", "No 2"],
  ]);

  const tooLong = failed(WHOLE_STEP, "Too long");
  expect(sendLines([tooLong])).toEqual([[WHOLE_STEP, "failed", "Too long"]]);
  expect(sendLines([row(0, {}), tooLong, failed(1)])).toEqual([
    [0, "succeeded", null],
    [1, "failed", "No 1"],
    [2, "failed", "Too long"],
  ]);
  // Exactly one line has a place of 0 or less.
  expect(sendLines([row(1, {}), tooLong])).toEqual([
    [1, "succeeded", null],
    [WHOLE_STEP, "failed", "Too long"],
  ]);
});

test("what waits has no line, and what is written already is not written again", () => {
  const unsure = row(1, {
    status: "waiting",
    finishedAt: null,
    error: { kind: "unknown", message: "Nobody knows" },
  });
  const steps = [row(0, {}), unsure];
  expect(sendLines(steps, { hasEnded: false })).toHaveLength(1);
  const written = [{ stepId: "send", place: 0 }];
  expect(sendLines(steps, { written })).toEqual([
    [1, "failed", "Nobody knows"],
  ]);
  const skipped = row(WHOLE_STEP, { status: "skipped", finishedAt: null });
  expect(sendLines([skipped])).toEqual([]);
});
