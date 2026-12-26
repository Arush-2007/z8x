import {
  type CountedLines,
  countRuns,
  countSteps,
  type DashboardDays,
  type DashboardWorkflow,
  listReasons,
  listRunGroups,
  type RunGroup,
  type RunsShown,
  readDashboardWorkflow,
  readVersions,
  type StepCounts,
  type WorkflowScope,
} from "@z8x/adapters/postgres";
import type { WorkflowStep } from "@z8x/core/contracts";
import type { AnyNode, Counted } from "@z8x/core/node-format";
import { nodes } from "@z8x/nodes";
import { database } from "../database";
import { formatDuration } from "../runs/format-duration";
import { timeOf } from "../runs/run-name";
import { inFull, inWords, keptToCountBy, numberOf, onBranch } from "./numbers";
import {
  type ChartSlot,
  type ChartUnit,
  chartSlots,
  type Period,
  readPeriod,
  todayIn,
  unitOf,
} from "./period";
import { stepTree, type TreeStep, wayTo } from "./step-tree";

const GROUPS_PER_PAGE = 5;
const RUNS_PER_GROUP = 50;
const REASONS = 50;
const MOST_RESULTS = 4;
/** With more branches, their names would not fit beside the step. */
const BRANCHES_IN_WORDS = 3;

/** Which step a drawing on the page belongs to. */
export type StepKind = Pick<WorkflowStep, "id" | "type" | "version">;

export interface StepView {
  id: string;
  name: string;
  ran: string;
  failed: number;
  /** The workflow went on each time. */
  wentOn: boolean;
  time: string | null;
  /** Of the slowest step, from 0 to 1. Null for a step that waits. */
  share: number | null;
  result: string;
  branches: {
    id: string;
    name: string;
    count: string;
    /** How often something under it went wrong. */
    failed: number;
    steps: StepView[];
  }[];
}

export interface ReasonView {
  reason: string;
  step: string;
  times: number;
  wentOn: boolean;
  /** The branches to open to see the step, as `step.branch`. */
  way: string[];
  /** Such as “Mumbai”, for the innermost of them. */
  branch: string | null;
}

export interface RunView {
  id: string;
  name: string;
  status: RunGroup["runs"][number]["status"];
  started: string | null;
  ended: string | null;
  /** The time that it worked, and the time that it waited. */
  took: string;
  waited: string | null;
  /** Such as “at Find customer”, or “14 of 15 emails sent”. */
  wrong: string | null;
  isGone: boolean;
}

export interface GroupView {
  /** Names it in the address. */
  key: string;
  /** Such as “3 rows changed”. Null for a run that began alone. */
  name: string | null;
  started: string | null;
  ended: string | null;
  took: string;
  worked: number;
  failed: number;
  open: number;
  runs: RunView[];
  /** How many of its runs are not among `runs`, and where to find them. */
  more: number;
  allRuns: string;
}

export interface DashboardView {
  workflow: Omit<DashboardWorkflow, "steps">;
  period: Period;
  today: string;
  unit: ChartUnit;
  /** Such as “IST (UTC+5:30)”. */
  zone: string;
  worked: number;
  failed: number;
  open: number;
  bars: (ChartSlot & { worked: number; failed: number })[];
  results: {
    stepId: string;
    number: string;
    words: string;
    /** It counts people, and not what the step did. */
    isPeople: boolean;
  }[];
  time: {
    average: string;
    longest: string;
    total: string;
    /** On average for each run. Null if none waited. */
    waiting: string | null;
    slowest: { stepId: string; name: string; time: string } | null;
  };
  steps: StepView[];
  /** Steps that the workflow no longer has. */
  goneSteps: StepView[];
  stepCount: number;
  reasons: ReasonView[];
  /** For the icons. */
  kinds: StepKind[];
  groups: GroupView[];
  show: RunsShown;
  page: number;
  allGroups: number;
  allRuns: number;
  /** A run on this page changes by itself in a moment. */
  isBusy: boolean;
}

/** A step of the live version, or of an older one if it is gone. */
interface KnownStep {
  step: WorkflowStep;
  node: AnyNode;
}

/** Null if the workspace has no such workflow. */
export async function readDashboard(
  scope: WorkflowScope,
  asked: Record<string, unknown>,
): Promise<DashboardView | null> {
  const found = await readDashboardWorkflow(database(), scope);
  if (!found) return null;
  const { steps: document, ...workflow } = found;
  const { timeZone } = workflow;
  const today = todayIn(timeZone);
  const period = readPeriod(asked, today);
  const unit = unitOf(period);
  const show = SHOWN.find((one) => one === asked.show) ?? "all";
  const days: DashboardDays = { ...scope, ...period, timeZone };

  const live = knownSteps(document.steps);
  const countBy = Object.fromEntries(
    [...live].flatMap(([id, { node }]) => {
      const kept = keptToCountBy(node);
      return kept ? [[id, kept]] : [];
    }),
  );
  const different = [...live].flatMap(([stepId, { node }]) =>
    numbersOf(node).flatMap((one) =>
      one.count === "different"
        ? [{ stepId, kept: one.of, words: one.many }]
        : [],
    ),
  );
  const [slots, counted, reasons, latest] = await Promise.all([
    countRuns(database(), days, unit),
    countSteps(database(), days, { countBy, different }),
    listReasons(database(), days, { atMost: REASONS }),
    listRunGroups(database(), days, {
      show,
      page: Math.trunc(Number(asked.page)) || 1,
      pageSize: GROUPS_PER_PAGE,
      runsPerGroup: RUNS_PER_GROUP,
      countBy,
    }),
  ]);

  const total = (
    name: "worked" | "failed" | "open" | "activeMs" | "waitedMs",
  ) => slots.reduce((sum, slot) => sum + slot[name], 0);
  const ended = total("worked") + total("failed");
  const known = await withGoneSteps(scope, live, counted);
  const table = new StepTable(known, counted, ended + total("open") > 0);
  const tree = stepTree(document, (id) => table.branchIds(id));
  const slowest = table.slowest();
  const nameOf = (stepId: string) => known.get(stepId)?.step.name ?? stepId;
  const slotAt = new Map(slots.map((slot) => [slot.at, slot]));
  const time = (date: Date | null) => date && timeOf(date, timeZone);

  return {
    workflow,
    period,
    today,
    unit,
    zone: zoneName(timeZone),
    worked: total("worked"),
    failed: total("failed"),
    open: total("open"),
    bars: chartSlots(period, today).map((slot) => ({
      ...slot,
      worked: slotAt.get(slot.at)?.worked ?? 0,
      failed: slotAt.get(slot.at)?.failed ?? 0,
    })),
    results: resultsOf(live, table, counted.different),
    time: {
      average: formatDuration(ended > 0 ? total("activeMs") / ended : null),
      longest: formatDuration(
        ended > 0 ? Math.max(...slots.map(({ longestMs }) => longestMs)) : null,
      ),
      total: formatDuration(ended > 0 ? total("activeMs") : null),
      waiting:
        total("waitedMs") > 0
          ? formatDuration(total("waitedMs") / ended)
          : null,
      slowest: slowest && {
        stepId: slowest.stepId,
        name: nameOf(slowest.stepId),
        time: formatDuration(slowest.averageMs),
      },
    },
    steps: tree.map((step) => table.view(step)),
    goneSteps: counted.steps
      .filter(({ stepId }) => !live.has(stepId) && known.has(stepId))
      .map(({ stepId }) => table.view({ id: stepId, branches: [] })),
    stepCount: document.steps.length,
    reasons: reasons.map(({ stepId, reason, ...one }) => {
      const way = [...wayTo(tree, stepId)];
      const inner = way.at(-1);
      return {
        ...one,
        reason: reason ?? "It failed without saying why",
        step: nameOf(stepId),
        way: way.map(([step, branch]) => `${step}.${branch}`),
        branch: inner ? table.branchName(...inner) : null,
      };
    }),
    kinds: [...known.values()].map(({ step: { id, type, version } }) => ({
      id,
      type,
      version,
    })),
    groups: latest.groups.map((group) => {
      const start = known.get(group.startStepId);
      const isAlone = group.size === 1;
      return {
        key: [group.createdAt.getTime(), group.parentRunId, group.startStepId]
          .filter(Boolean)
          .join("-"),
        name: isAlone ? null : groupName(group, start?.node),
        started: time(group.startedAt),
        ended: time(group.finishedAt),
        took: tookOf(group.startedAt, group.finishedAt, group.longestMs),
        worked: group.worked,
        failed: group.failed,
        open: group.open,
        runs: group.runs.map((run) => ({
          id: run.id,
          name: run.name,
          status: run.status,
          started: time(run.startedAt),
          ended: time(run.finishedAt),
          took: tookOf(run.startedAt, run.finishedAt, run.activeMs),
          waited: run.waitedMs >= 1_000 ? formatDuration(run.waitedMs) : null,
          wrong: run.wrong && whatWentWrong(run, run.wrong, known),
          isGone: run.isGone,
        })),
        more: group.size - group.runs.length,
        allRuns: group.parentRunId
          ? `/executions?split=${group.parentRunId}`
          : `/executions?workflow=${scope.workflowId}`,
      };
    }),
    show,
    page: latest.page,
    allGroups: latest.allGroups,
    allRuns: latest.allRuns,
    // One that waits for a person or a date may do so for weeks.
    isBusy: latest.groups.some(({ runs }) =>
      runs.some(({ status }) => status === "queued" || status === "running"),
    ),
  };
}

function tookOf(
  startedAt: Date | null,
  finishedAt: Date | null,
  activeMs: number,
): string {
  if (!finishedAt) return "In progress";
  return startedAt ? formatDuration(activeMs) : "—";
}

const SHOWN: RunsShown[] = ["all", "worked", "failed"];

const numbersOf = (node: AnyNode): Counted[] => node.dashboard?.numbers ?? [];

const knownSteps = (steps: WorkflowStep[]): Map<string, KnownStep> =>
  new Map(
    steps.flatMap((step) => {
      const node = nodes.find(step.type, step.version);
      return node ? [[step.id, { step, node }] as const] : [];
    }),
  );

type Counts = Awaited<ReturnType<typeof countSteps>>;

/**
 * Adds the steps that the workflow no longer has, as their last version had them.
 * A branch that was removed from a step gets its name back in the same way.
 */
async function withGoneSteps(
  scope: WorkflowScope,
  live: Map<string, KnownStep>,
  { steps, lines }: Counts,
): Promise<Map<string, KnownStep & { oldNames?: Record<string, string> }>> {
  const gone = steps.filter(({ stepId }) => !live.has(stepId));
  const oldLines = lines.filter(({ stepId, branch }) => {
    const known = live.get(stepId);
    return known && branch !== null && !branchIdsOf(known).includes(branch);
  });
  const versions = await readVersions(database(), scope, [
    ...new Set([...gone, ...oldLines].map(({ version }) => version)),
  ]);
  const all = new Map<
    string,
    KnownStep & { oldNames?: Record<string, string> }
  >(live);
  const stepIn = (version: number, stepId: string) =>
    versions.get(version)?.steps.find(({ id }) => id === stepId);
  for (const { stepId, version } of gone) {
    const step = stepIn(version, stepId);
    const node = step && nodes.find(step.type, step.version);
    if (node) all.set(stepId, { step, node });
  }
  for (const { stepId, version, branch } of oldLines) {
    const known = all.get(stepId);
    const step = stepIn(version, stepId);
    if (!known || branch === null) continue;
    const name = step && known.node.branchNames?.(step.settings)[branch];
    all.set(stepId, {
      ...known,
      oldNames: { ...known.oldNames, [branch]: name ?? "Deleted branch" },
    });
  }
  return all;
}

function branchIdsOf({ step, node }: KnownStep): string[] {
  const { branches = [] } = node;
  return typeof branches === "function" ? branches(step.settings) : branches;
}

/** What stands in the rows of the steps. */
class StepTable {
  readonly #steps: Map<string, StepCounts>;
  readonly #lines: Map<string, CountedLines[]>;

  constructor(
    readonly known: Map<
      string,
      KnownStep & { oldNames?: Record<string, string> }
    >,
    readonly counted: Counts,
    readonly hasRuns: boolean,
  ) {
    this.#steps = new Map(counted.steps.map((one) => [one.stepId, one]));
    this.#lines = Map.groupBy(counted.lines, ({ stepId }) => stepId);
  }

  linesOf = (stepId: string) => this.#lines.get(stepId) ?? [];

  /** Those of the live version, and removed ones that something took. */
  branchIds(stepId: string): string[] {
    const known = this.known.get(stepId);
    if (!known) return [];
    return [...branchIdsOf(known), ...Object.keys(known.oldNames ?? {})];
  }

  branchName(stepId: string, branch: string): string {
    const known = this.known.get(stepId);
    const names = known?.node.branchNames?.(known.step.settings);
    return names?.[branch] ?? known?.oldNames?.[branch] ?? branch;
  }

  slowest(): { stepId: string; averageMs: number } | null {
    let slowest: { stepId: string; averageMs: number } | null = null;
    for (const { stepId, averageMs, isWait } of this.counted.steps) {
      if (averageMs === null || isWait || !this.known.has(stepId)) continue;
      if (!slowest || averageMs > slowest.averageMs) {
        slowest = { stepId, averageMs };
      }
    }
    return slowest;
  }

  numberOf(stepId: string, one: Counted): number {
    const known = this.known.get(stepId);
    if (!known) return 0;
    const texts = this.counted.different.find(
      (found) => found.stepId === stepId && found.words === one.many,
    );
    return numberOf(one, known.node, this.linesOf(stepId), texts?.texts ?? 0);
  }

  view({ id, branches }: TreeStep): StepView {
    const { ran, failed, broke, averageMs, isWait } = this.#steps.get(id) ?? {
      ...{ ran: 0, failed: 0, broke: 0, averageMs: null, isWait: false },
    };
    const most = this.slowest()?.averageMs ?? 0;
    const node = this.known.get(id)?.node;
    return {
      id,
      name: this.known.get(id)?.step.name ?? id,
      ran: inFull(ran),
      failed,
      wentOn: broke === 0,
      time: averageMs === null ? null : formatDuration(averageMs),
      share:
        averageMs === null || isWait || most === 0 ? null : averageMs / most,
      result: this.#result(id, ran, failed),
      branches: branches.map((branch) => {
        const steps = branch.steps.map((step) => this.view(step));
        return {
          id: branch.id,
          name: this.branchName(id, branch.id),
          count: inFull(node ? onBranch(node, this.linesOf(id), branch.id) : 0),
          failed: steps.reduce((sum, step) => sum + failedIn(step), 0),
          steps,
        };
      }),
    };
  }

  #result(stepId: string, ran: number, failed: number): string {
    const known = this.known.get(stepId);
    if (!known || !this.hasRuns) return "—";
    if (ran === 0) return "Not reached";
    const { node } = known;
    const numbers = numbersOf(node);
    const said =
      numbers.length > 0
        ? inWords(
            numbers.map((one) => ({ one, number: this.numberOf(stepId, one) })),
          )
        : this.#branchesInWords(stepId, node);
    return said ?? (failed > 0 ? `${inFull(failed)} failed` : "—");
  }

  #branchesInWords(stepId: string, node: AnyNode): string | null {
    const ids = this.branchIds(stepId);
    if (ids.length > BRANCHES_IN_WORDS) return `${ids.length} paths`;
    // A name that somebody wrote, such as that of a case, stays as it is.
    const nameOf = (id: string) => {
      const name = this.branchName(stepId, id);
      return typeof node.branches === "function" ? name : name.toLowerCase();
    };
    const taken = ids.flatMap((id) => {
      const count = onBranch(node, this.linesOf(stepId), id);
      return count > 0 ? [`${inFull(count)} ${nameOf(id)}`] : [];
    });
    return taken.length > 0 ? taken.join(", ") : null;
  }
}

const failedIn = ({ failed, branches }: StepView): number =>
  branches.reduce((sum, branch) => sum + branch.failed, failed);

/**
 * What the workflow did, in at most four numbers: what its steps sent and wrote,
 * or else what started it. Steps with the same words are added up.
 */
function resultsOf(
  live: Map<string, KnownStep>,
  table: StepTable,
  different: Counts["different"],
): DashboardView["results"] {
  const all = [...live].flatMap(([stepId, { node }]) =>
    numbersOf(node).map((one) => ({ stepId, one, isStart: !!node.start })),
  );
  const main = all.filter(({ one }) => one.isMain);
  const shown = main.length > 0 ? main : all.filter(({ isStart }) => isStart);
  return [...Map.groupBy(shown, ({ one }) => one.many)]
    .slice(0, MOST_RESULTS)
    .flatMap(([words, same]) => {
      const [first] = same;
      if (!first) return [];
      const number =
        first.one.count === "different"
          ? (different.find((one) => one.stepId === null && one.words === words)
              ?.texts ?? 0)
          : same.reduce(
              (sum, { stepId, one }) => sum + table.numberOf(stepId, one),
              0,
            );
      return [
        {
          stepId: first.stepId,
          number: inFull(number),
          words,
          isPeople: first.one.count === "different",
        },
      ];
    });
}

function groupName(
  { size, parentRunId, started }: RunGroup,
  node: AnyNode | undefined,
): string {
  if (parentRunId) return `Split into ${inFull(size)} runs`;
  const said =
    node &&
    inWords(
      numbersOf(node).map((one) => ({
        one,
        number: numberOf(one, node, started, 0),
      })),
    );
  return said ?? `${inFull(size)} runs`;
}

/** Where a run failed, or how much of a step went well. */
function whatWentWrong(
  { status }: RunGroup["runs"][number],
  { stepId, done, all }: { stepId: string; done: number; all: number },
  known: Map<string, KnownStep>,
): string | null {
  const found = known.get(stepId);
  if (!found) return null;
  const [first] = numbersOf(found.node);
  if (status === "done_with_errors" && all > 1 && first?.count === "done") {
    return `${done} of ${all} ${first.many}`;
  }
  return `at ${found.step.name}`;
}

/** Such as “IST (UTC+5:30)”. */
function zoneName(timeZone: string): string {
  const nameIn = (timeZoneName: "short" | "shortOffset") =>
    new Intl.DateTimeFormat("en-IN", { timeZone, timeZoneName })
      .formatToParts()
      .find(({ type }) => type === "timeZoneName")?.value ?? "";
  const offset = nameIn("shortOffset").replace("GMT", "UTC");
  const short = nameIn("short");
  return short.startsWith("GMT") || short === "UTC"
    ? offset
    : `${short} (${offset})`;
}
