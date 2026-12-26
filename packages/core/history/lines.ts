import type {
  ActionLine,
  HistoryRun,
  HistoryStep,
} from "../contracts/history-store";
import type { ItemOrigin } from "../contracts/items";
import { WHOLE_STEP } from "../contracts/run-store";
import type { PublishedWorkflow } from "../contracts/workflow";
import { arrivingItems, planRun, type RunOutput } from "../engine/plan";

/** A line without the values that its node keeps, and where to find those. */
export interface Draft extends Omit<ActionLine, "kept"> {
  /** Null for the trigger, which has no row. */
  row: HistoryStep | null;
  /** The places of its items among those of the row. */
  given: number[];
  /** The first item that it was made of, whose values fill in the settings. */
  origin: ItemOrigin | undefined;
}

export interface Drafts {
  lines: Draft[];
  /** What each step gave, without the items themselves. */
  outputs: Map<string, RunOutput>;
}

/**
 * One line for everything that the run has done so far. A step has none while it
 * waits, and none if nothing arrived there.
 */
export function draftLines(
  run: HistoryRun,
  workflow: PublishedWorkflow,
): Drafts {
  const outputs = outputsOf(run);
  const plan = new Map(
    planRun(workflow, run.startStepId).map((planned) => [
      planned.step.id,
      planned,
    ]),
  );
  const byStep = Map.groupBy(run.steps, ({ stepId }) => stepId);
  const lines = [...byStep].flatMap(([stepId, rows]) => {
    const planned = plan.get(stepId);
    const arriving = planned ? arrivingItems(planned, outputs) : [];
    return linesOfStep(rows, arriving, run);
  });
  const written = new Set(run.written.map(keyOf));
  return {
    lines: [...triggerLine(run), ...lines].filter(
      (line) => !written.has(keyOf(line)),
    ),
    outputs,
  };
}

const keyOf = ({ stepId, place }: Pick<ActionLine, "stepId" | "place">) =>
  `${stepId} ${place}`;

/** As the engine puts them together before it goes on with a run. */
function outputsOf({ steps, startStepId, started, split }: HistoryRun) {
  const outputs = new Map<string, RunOutput>();
  const trigger = split?.trigger ?? { stepId: startStepId, started };
  outputs.set(trigger.stepId, {
    items: [],
    origins: Array.from({ length: trigger.started }, () => []),
    branches: null,
  });
  for (const row of [...(split?.earlierSteps ?? []), ...steps]) {
    if (row.itemIndex !== WHOLE_STEP || row.status !== "succeeded") continue;
    outputs.set(row.stepId, {
      items: [],
      origins: row.origins ?? [],
      branches: row.branches,
      ...(split && row.stepId === startStepId && { only: split.itemIndex }),
    });
  }
  return outputs;
}

/** A run of a split has none, because its trigger started the run before. */
function triggerLine(run: HistoryRun): Draft[] {
  if (run.split) return [];
  return [
    {
      stepId: run.startStepId,
      place: WHOLE_STEP,
      version: versionAt(run, run.createdAt),
      status: "succeeded",
      way: null,
      items: run.started,
      arrived: null,
      error: null,
      startedAt: null,
      finishedAt: run.createdAt,
      waitedFor: null,
      row: null,
      given: Array.from({ length: run.started }, (_, index) => index),
      origin: undefined,
    },
  ];
}

function linesOfStep(
  rows: HistoryStep[],
  arriving: ItemOrigin[],
  run: HistoryRun,
): Draft[] {
  const whole = rows.find(({ itemIndex }) => itemIndex === WHOLE_STEP);
  const sent = rows.filter(
    (row) => row.itemIndex !== WHOLE_STEP && isOver(row, run),
  );
  const lines = sent.map((row) =>
    lineOf(row, row.itemIndex, run, {
      arrived: 1,
      origin: arriving[row.itemIndex],
    }),
  );
  if (!whole || !isOver(whole, run)) return lines;

  if (sent.length === 0) {
    return linesByWay(whole).map(({ place, given }, index) =>
      lineOf(whole, place, run, {
        given,
        // What holds for the whole step stands in its first line.
        arrived: index === 0 ? arriving.length : null,
        hasError: index === 0,
        origin: arriving[0],
      }),
    );
  }
  // The items say it themselves, unless the step failed before all were sent.
  const isSaidByItems =
    whole.status !== "failed" ||
    (sent.length === arriving.length &&
      sent.every(({ status }) => status === "failed"));
  if (isSaidByItems) return lines;
  const last = Math.max(...sent.map(({ itemIndex }) => itemIndex));
  const hasFirst = sent.some(({ itemIndex }) => itemIndex === 0);
  const place = hasFirst ? last + 1 : WHOLE_STEP;
  return [
    ...lines,
    lineOf(whole, place, run, {
      arrived: null,
      origin: undefined,
    }),
  ];
}

/** What went wrong and was waiting for another try will not get one any more. */
const isOver = ({ status, error }: HistoryStep, { hasEnded }: HistoryRun) =>
  status === "waiting"
    ? hasEnded && error !== null
    : status === "succeeded" || status === "failed";

/** The items of a step by the way they took. A single way is the whole step. */
function linesByWay({ origins, branches }: HistoryStep) {
  const places = (origins ?? []).map((_, index) => index);
  const ways = [
    ...Map.groupBy(places, (index) => branches?.[index] ?? null).values(),
  ];
  return ways.length > 1
    ? ways.map((given) => ({ place: given[0] ?? 0, given }))
    : [{ place: WHOLE_STEP, given: places }];
}

function lineOf(
  row: HistoryStep,
  place: number,
  run: HistoryRun,
  {
    arrived,
    origin,
    given = (row.origins ?? []).map((_, index) => index),
    hasError = true,
  }: {
    arrived: number | null;
    origin: ItemOrigin | undefined;
    given?: number[];
    hasError?: boolean;
  },
): Draft {
  // What was being sent when a worker died has no time of its own.
  const finishedAt = row.finishedAt ?? run.finishedAt ?? new Date();
  const [first = 0] = given;
  const isGood = row.status === "succeeded";
  return {
    stepId: row.stepId,
    place,
    version: versionAt(run, finishedAt),
    status: isGood ? "succeeded" : "failed",
    way: row.branches?.[first] ?? null,
    items: isGood ? given.length : 0,
    arrived,
    error: hasError ? (row.error?.message ?? null) : null,
    startedAt: row.startedAt,
    finishedAt,
    waitedFor: row.waitedFor,
    row,
    given: isGood ? given : [],
    origin: (isGood ? row.origins?.[first]?.[0] : undefined) ?? origin,
  };
}

/** The version that the run had at that time. Its line still names an older one. */
function versionAt(
  { version, lineVersion, firstVersion, movedAt }: HistoryRun,
  time: Date,
): number {
  if (!movedAt || time >= movedAt) return version;
  return lineVersion === version ? (firstVersion ?? version) : lineVersion;
}
