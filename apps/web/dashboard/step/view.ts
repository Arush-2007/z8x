import {
  countSteps,
  type DashboardDays,
  type DashboardWorkflow,
  listReasons,
  listStepLines,
  listStepSetups,
  measureStep,
  readDashboardWorkflow,
  readLastKept,
  readTriggerSetup,
  readVersions,
  type StepLineGroup,
  type StepMeasures,
  type StepSetup,
  type WorkflowScope,
} from "@z8x/adapters/postgres";
import type { PublishedWorkflow, WorkflowStep } from "@z8x/core/contracts";
import type { Counted, NodeInStep } from "@z8x/core/node-format";
import { inOrder } from "@z8x/core/references";
import { database } from "../../database";
import { describe } from "../../runs/describe-step";
import { formatDuration } from "../../runs/format-duration";
import { timeOf } from "../../runs/run-name";
import { webhookOf } from "../../triggers";
import { inFull, inWords, numberOf } from "../numbers";
import {
  dayName,
  type Period,
  readPeriod,
  todayIn,
  usualPeriod,
} from "../period";
import {
  type Counts,
  type KnownStep,
  knownSteps,
  nodeIn,
  numbersOf,
  StepTable,
  whatToCount,
  withGoneSteps,
} from "../step-table";
import { zoneName } from "../view";
import { filled, type LineSource, type Said, wordsOf } from "./line-words";
import { referenceNames, type Setting, setupOf } from "./setup";

const LINES_PER_PAGE = 4;
const RUNS_TOGETHER = 50;
const REASONS = 50;
const SETUPS = 20;
/** Of the branches of a step, beside its times. */
const MOST_BRANCHES = 3;
/** With more numbers of its own, the times have a box for themselves. */
const MOST_BESIDE_TIMES = 3;

export interface StepNumber {
  number: string;
  words: string;
  kind: "count" | "people" | "average" | "longest";
}

export interface StepLineView {
  key: string;
  said: Said;
  /** Beside the label, where a line does not begin with the name of its run. */
  runName: string | null;
  started: string;
  ended: string;
  /** Null for a trigger, which takes no time. */
  took: string | null;
  /** The run of the line, or all runs that began together. */
  runs: { id: string; name: string; isGone: boolean }[];
  /** How many more began with them. */
  more: number;
  /** What a popup can show, and what its button says, such as “View row”. */
  opens: {
    button: string;
    title: string;
    lines: { runId: string; place: number }[];
  } | null;
}

export interface StepPageView {
  stepId: string;
  workflowName: string;
  /** The workflow was closed, so nobody can change the step any more. */
  isClosed: boolean;
  name: string;
  nodeName: string;
  kind: Pick<WorkflowStep, "type" | "version">;
  /** Such as “Email”, for the titles of the boxes. */
  about: string;
  /** Such as “Step 3 of 5”. */
  place: string;
  period: Period;
  today: string;
  zone: string;
  /** Emails for a step that sends them, otherwise runs. */
  counted: { one: string; many: string };
  worked: number;
  failed: number;
  numbers: StepNumber[];
  /** The times, if they do not fit beside the numbers. */
  times: StepNumber[] | null;
  isTrigger: boolean;
  search: { text: string; hint: string };
  ways: { id: string; name: string; count: string }[];
  way: string | null;
  onlyFailed: boolean;
  lines: StepLineView[];
  page: number;
  pageSize: number;
  /** Lines of all pages, without `onlyFailed` and with it. */
  all: number;
  allFailed: number;
  /** How many runs the lines on all pages belong to. */
  runs: number;
  reasons: { reason: string; times: number; wentOn: boolean }[];
  setup: {
    choices: { number: number; name: string }[];
    /** Null for a workflow that was never published. */
    chosen: number | null;
    settings: Setting[];
  };
}

/** Null if the workspace has no such workflow, or it never had such a step. */
export async function readStepPage(
  scope: WorkflowScope,
  stepId: string,
  asked: Record<string, unknown>,
): Promise<StepPageView | null> {
  const [found, setups] = await Promise.all([
    readDashboardWorkflow(database(), scope),
    listStepSetups(database(), scope, stepId, { atMost: SETUPS }),
  ]);
  if (!found) return null;
  const { timeZone } = found;
  const setup =
    setups.find(({ number }) => number === Number(asked.setup)) ?? setups[0];
  const shown =
    setup &&
    (await readVersions(database(), scope, [setup.number])).get(setup.number);
  const live = knownSteps(found.steps.steps).get(stepId);
  const known =
    live ?? (shown && knownSteps(shown.steps).get(stepId)) ?? undefined;
  if (!known) return null;

  const { node, step } = known;
  const today = todayIn(timeZone);
  const period = readPeriod(asked, today, usualPeriod(found, today));
  const days: DashboardDays = { ...scope, ...period, timeZone };
  const isTrigger = node.start !== undefined;
  const each = node.dashboard?.each;
  const text = typeof asked.q === "string" ? asked.q.trim() : "";
  const way = typeof asked.way === "string" && asked.way ? asked.way : null;
  const onlyFailed = asked.show === "failed";
  const only = new Map([[stepId, known]]);
  const counting = whatToCount(only);

  const [counted, measures, latest, reasons] = await Promise.all([
    countSteps(database(), days, { ...counting, stepId }),
    measureStep(database(), days, { stepId, range: rangeOf(node) }),
    listStepLines(database(), days, {
      stepId,
      filter: {
        onlyFailed,
        way,
        search: text ? { text, kept: each?.searchBy ?? null } : null,
      },
      page: Math.trunc(Number(asked.page)) || 1,
      pageSize: LINES_PER_PAGE,
      // One look at a sheet can start many runs at once.
      together:
        node.start?.kind === "check"
          ? { atMost: RUNS_TOGETHER, countBy: counting.countBy }
          : undefined,
    }),
    listReasons(database(), days, { atMost: REASONS, stepId }),
  ]);
  const steps = await withGoneSteps(scope, only, counted);
  const table = new StepTable(steps, counted, true);
  const [versions, settings] = await Promise.all([
    readVersions(database(), scope, [
      ...new Set(
        latest.groups.flatMap(({ lines }) =>
          lines.map(({ version }) => version),
        ),
      ),
    ]),
    readSetup(scope, { step, node }, shown ?? found.steps, {
      isLatest: live !== undefined && setup?.until === null,
    }),
  ]);
  const totals = totalsOf(node, counted, measures);
  const own = ownNumbers(stepId, node, table, measures);
  const times = isTrigger ? [] : timesOf(node, totals, table.isWait(stepId));
  const newest = latest.groups[0]?.lines[0]?.runName;

  return {
    stepId,
    workflowName: found.name,
    isClosed: found.closedAt !== null,
    name: step.name,
    nodeName: node.name,
    kind: { type: step.type, version: step.version },
    about: node.dashboard?.about ?? node.name,
    place: placeOf(found, stepId, isTrigger),
    period,
    today,
    zone: zoneName(timeZone),
    counted: each ?? { one: "run", many: "runs" },
    worked: totals.all - totals.failed,
    failed: totals.failed,
    numbers: own.length > MOST_BESIDE_TIMES ? own : [...own, ...times],
    times: own.length > MOST_BESIDE_TIMES ? times : null,
    isTrigger,
    search: {
      text,
      hint: each ? `Search ${each.searchName}` : searchHint(newest),
    },
    ways: table.ways(stepId).map(({ id, name, lines }) => ({
      id,
      name,
      count: inFull(lines),
    })),
    way,
    onlyFailed,
    lines: latest.groups.map((group) =>
      lineView(group, {
        node,
        stepIn: (version) =>
          versions.get(version)?.steps.find(({ id }) => id === stepId),
        branchName: (id) => table.branchName(stepId, id),
        timeZone,
      }),
    ),
    page: latest.page,
    pageSize: LINES_PER_PAGE,
    all: latest.all,
    allFailed: latest.failed,
    runs: latest.runs,
    reasons: reasons.map(({ reason, times, wentOn }) => ({
      reason: reason ?? "It failed without saying why",
      times,
      wentOn,
    })),
    setup: {
      choices: setups.map((one) => ({
        number: one.number,
        name: setupName(one, today, timeZone),
      })),
      chosen: setup?.number ?? null,
      settings,
    },
  };
}

/** Such as “Search by number, such as #12”. */
const searchHint = (newest = "") => {
  const by = /^#\d+$/.test(newest) ? "number" : "name";
  // A long name would not fit into the field.
  return newest !== "" && newest.length <= 12
    ? `Search by ${by}, such as ${newest}`
    : `Search by ${by}`;
};

/** The numbers that it keeps, such as the results of Calculator. */
const rangeOf = (node: NodeInStep): string | undefined =>
  Object.entries(node.dashboard?.output ?? {}).find(
    ([, as]) => as === "range",
  )?.[0];

function placeOf(
  { steps }: DashboardWorkflow,
  stepId: string,
  isTrigger: boolean,
): string {
  const at = inOrder(steps).findIndex(({ id }) => id === stepId);
  if (at === -1) return "No longer in the workflow";
  return isTrigger ? "Trigger" : `Step ${at + 1} of ${steps.steps.length}`;
}

interface Totals {
  all: number;
  failed: number;
  averageMs: number | null;
  longestMs: number | null;
}

/** Of emails, or else of runs. */
function totalsOf(
  node: NodeInStep,
  { steps: [step] }: Counts,
  measures: StepMeasures,
): Totals {
  return node.dashboard?.each
    ? {
        all: measures.lines,
        failed: measures.failedLines,
        averageMs: measures.averageLineMs,
        longestMs: measures.longestLineMs,
      }
    : {
        all: step?.ran ?? 0,
        failed: step?.failed ?? 0,
        averageMs: step?.averageMs ?? null,
        longestMs: measures.longestRunMs,
      };
}

function timesOf(
  node: NodeInStep,
  { averageMs, longestMs }: Totals,
  isWait: boolean,
): StepNumber[] {
  const waits =
    isWait || numbersOf(node).some(({ count }) => count === "waiting");
  const time = waits ? "wait" : "time";
  return [
    {
      number: formatDuration(averageMs),
      words: `Average ${time}`,
      kind: "average",
    },
    {
      number: formatDuration(longestMs),
      words: `Longest ${time}`,
      kind: "longest",
    },
  ];
}

/** Its own numbers, or how many times each branch was taken. */
function ownNumbers(
  stepId: string,
  node: NodeInStep,
  table: StepTable,
  measures: StepMeasures,
): StepNumber[] {
  const numbers = numbersOf(node);
  if (numbers.length > 0) {
    return numbers.map((one) => {
      const number = measured(one, measures) ?? table.numberOf(stepId, one);
      return {
        number: number === null ? "—" : inFull(number),
        words: number === 1 ? one.one : one.many,
        kind: one.count === "different" ? "people" : "count",
      };
    });
  }
  const ways = table.ways(stepId);
  const sorted = ways.toSorted((a, b) => b.count - a.count);
  const isMany = ways.length > MOST_BRANCHES;
  const most = isMany ? sorted.slice(0, MOST_BRANCHES - 1) : ways;
  const others = isMany ? sorted.slice(MOST_BRANCHES - 1) : [];
  return [
    ...most.map(({ name, count }) => ({ name, count })),
    ...(others.length > 0
      ? [
          {
            name: "Other cases",
            count: others.reduce((sum, { count }) => sum + count, 0),
          },
        ]
      : []),
  ].map(({ name, count }) => ({
    number: inFull(count),
    words: name,
    kind: "count",
  }));
}

/** Undefined for a number that the lines themselves tell. */
function measured(
  one: Counted,
  { waiting, runsWorked, runsFailed, least, most, sum, numbers }: StepMeasures,
): number | null | undefined {
  switch (one.count) {
    case "waiting":
      return waiting;
    case "runs-worked":
      return runsWorked;
    case "runs-failed":
      return runsFailed;
    case "least":
      return least;
    case "most":
      return most;
    case "average":
      return sum === null || numbers === 0 ? null : sum / numbers;
  }
}

function lineView(
  group: StepLineGroup,
  {
    node: now,
    stepIn,
    branchName,
    timeZone,
  }: Pick<LineSource, "node" | "branchName" | "timeZone"> & {
    stepIn: (version: number) => WorkflowStep | undefined;
  },
): StepLineView {
  const [first] = group.lines;
  if (!first) throw new Error("A group without a line");
  // It may have done something else then.
  const step = stepIn(first.version);
  const node = (step && nodeIn(step)) ?? now;
  const { content, each } = node.dashboard ?? {};
  const source: LineSource = {
    line: first,
    node,
    settings: step?.settings ?? {},
    branchName,
    timeZone,
  };
  const isAlone = group.size === 1;
  const said = isAlone
    ? wordsOf(source, each ? null : first.runName)
    : wordsOfMany(group, source);
  const canOpen =
    content &&
    first.status === "succeeded" &&
    first.items > 0 &&
    (!content.when || first.way === content.when.branch);
  const items = isAlone ? first.items : group.size;
  const time = (date: Date) => timeOf(date, timeZone);
  return {
    key: `${first.runId}-${first.place}`,
    said,
    runName: each ? first.runName : null,
    // A trigger is there at once.
    started: time(first.startedAt ?? first.finishedAt),
    ended: time(first.finishedAt),
    took: node.start
      ? null
      : formatDuration(
          first.startedAt &&
            first.finishedAt.getTime() - first.startedAt.getTime(),
        ),
    runs: group.lines.map(({ runId, runName, isGone }) => ({
      id: runId,
      name: runName,
      isGone,
    })),
    more: group.size - group.lines.length,
    opens: canOpen
      ? {
          button: `View ${items === 1 ? content.one : content.many}`,
          title:
            (isAlone ? filled(content.title, source) : said.text) ?? node.name,
          lines: group.lines.map(({ runId, place }) => ({ runId, place })),
        }
      : null,
  };
}

/** Such as “3 rows changed: Status, Price”, for runs that began together. */
function wordsOfMany(
  { lines, counted, size }: StepLineGroup,
  source: LineSource,
): Said {
  const { node } = source;
  const labels = new Set(
    lines.map((line) => wordsOf({ ...source, line }, "").label),
  );
  const text =
    inWords(
      numbersOf(node).map((one) => ({
        one,
        number: numberOf(one, node, counted, 0),
      })),
    ) ?? `${inFull(size)} runs`;
  const marked =
    node.dashboard?.content?.kind === "rows" && node.dashboard.content.marked;
  const columns = new Set(
    lines.flatMap(({ kept }) => {
      if (!marked || marked === "all" || !("field" in marked)) return [];
      const names = kept?.[marked.field];
      return Array.isArray(names) ? names.map(String) : [];
    }),
  );
  return {
    label: labels.size === 1 ? ([...labels][0] ?? "") : "Changed",
    text: columns.size > 0 ? `${text}: ${[...columns].join(", ")}` : text,
    below: null,
    look: "good",
  };
}

/** Such as “18 Dec · Latest”, or “2 Dec – 18 Dec”. */
function setupName(
  { from, until }: StepSetup,
  today: string,
  timeZone: string,
): string {
  const day = (date: Date) => dayName(todayIn(timeZone, date), today);
  return until ? `${day(from)} – ${day(until)}` : `${day(from)} · Latest`;
}

async function readSetup(
  scope: WorkflowScope,
  { step: { id }, node }: KnownStep,
  document: Pick<PublishedWorkflow, "steps"> &
    Partial<Pick<PublishedWorkflow, "inputs">>,
  { isLatest }: { isLatest: boolean },
): Promise<Setting[]> {
  const step = document.steps.find((one) => one.id === id);
  const input = step && describe(step)?.input;
  if (!step || !input) return [];
  const settings = setupOf(
    step.settings,
    input,
    referenceNames(
      document.steps,
      (one) => describe(one)?.output,
      document.inputs ?? [],
    ),
  );
  const { shownOnce } = node.dashboard ?? {};
  const [once, address] = await Promise.all([
    shownOnce &&
      readLastKept(database(), scope, { stepId: id, kept: shownOnce.kept }),
    isLatest && node.start?.kind === "webhook" ? readAddress(scope, id) : null,
  ]);
  return [
    ...(shownOnce && once ? [{ title: shownOnce.title, value: once }] : []),
    ...(address ? [{ title: "Address", value: address }] : []),
    ...settings,
  ];
}

async function readAddress(
  scope: WorkflowScope,
  stepId: string,
): Promise<string | null> {
  const found = await readTriggerSetup(database(), { ...scope, stepId });
  const webhook = found?.trigger && (await webhookOf(found.trigger));
  return webhook ? webhook.address : null;
}
