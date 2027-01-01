import {
  type CountedLines,
  type countSteps,
  readVersions,
  type StepCounts,
  type WorkflowScope,
} from "@z8x/adapters/postgres";
import type { WorkflowStep } from "@z8x/core/contracts";
import { asSetIn, type Counted, type NodeInStep } from "@z8x/core/node-format";
import { nodes } from "@z8x/nodes";
import { database } from "../database";
import { formatDuration } from "../runs/format-duration";
import { inFull, inWords, keptToCountBy, numberOf, onBranch } from "./numbers";
import type { TreeStep } from "./step-tree";

/** With more branches, their names would not fit beside the step. */
const BRANCHES_IN_WORDS = 3;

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

/** A step of the live version, or of an older one if it is gone. */
export interface KnownStep {
  step: WorkflowStep;
  node: NodeInStep;
  /** Of branches that the live version no longer has. */
  oldNames?: Record<string, string>;
}

export const numbersOf = (node: NodeInStep): Counted[] =>
  node.dashboard?.numbers ?? [];

export function nodeIn({
  type,
  version,
  settings,
}: WorkflowStep): NodeInStep | undefined {
  const node = nodes.find(type, version);
  return node && asSetIn(node, settings);
}

export const knownSteps = (steps: WorkflowStep[]): Map<string, KnownStep> =>
  new Map(
    steps.flatMap((step) => {
      const node = nodeIn(step);
      return node ? [[step.id, { step, node }] as const] : [];
    }),
  );

/** What `countSteps` needs to know for the numbers of these steps. */
export function whatToCount(steps: Map<string, KnownStep>) {
  const all = [...steps];
  return {
    countBy: Object.fromEntries(
      all.flatMap(([id, { node }]) => {
        const kept = keptToCountBy(node);
        return kept ? [[id, kept]] : [];
      }),
    ),
    different: all.flatMap(([stepId, { node }]) =>
      numbersOf(node).flatMap((one) =>
        one.count === "different"
          ? [{ stepId, kept: one.of, words: one.many }]
          : [],
      ),
    ),
  };
}

export type Counts = Awaited<ReturnType<typeof countSteps>>;

/**
 * Adds the steps that the workflow no longer has, as their last version had them.
 * A branch that was removed from a step gets its name back in the same way.
 */
export async function withGoneSteps(
  scope: WorkflowScope,
  live: Map<string, KnownStep>,
  { steps, lines }: Counts,
): Promise<Map<string, KnownStep>> {
  const gone = steps.filter(({ stepId }) => !live.has(stepId));
  const oldLines = lines.filter(({ stepId, branch }) => {
    const known = live.get(stepId);
    return known && branch !== null && !branchIdsOf(known).includes(branch);
  });
  const versions = await readVersions(database(), scope, [
    ...new Set([...gone, ...oldLines].map(({ version }) => version)),
  ]);
  const all = new Map<string, KnownStep>(live);
  const stepIn = (version: number, stepId: string) =>
    versions.get(version)?.steps.find(({ id }) => id === stepId);
  for (const { stepId, version } of gone) {
    const step = stepIn(version, stepId);
    const node = step && nodeIn(step);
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

export function branchIdsOf({ step, node }: KnownStep): string[] {
  const { branches = [] } = node;
  return typeof branches === "function" ? branches(step.settings) : branches;
}

/** What stands in the rows of the steps. */
export class StepTable {
  readonly #steps: Map<string, StepCounts>;
  readonly #lines: Map<string, CountedLines[]>;

  constructor(
    readonly known: Map<string, KnownStep>,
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

  /** How many items took each branch, and how many lines there are of it. */
  ways(
    stepId: string,
  ): { id: string; name: string; count: number; lines: number }[] {
    const node = this.known.get(stepId)?.node;
    if (!node) return [];
    return this.branchIds(stepId).map((id) => ({
      id,
      name: this.branchName(stepId, id),
      count: onBranch(node, this.linesOf(stepId), id),
      lines: this.linesOf(stepId).reduce(
        (sum, { branch, done }) => sum + (branch === id ? done : 0),
        0,
      ),
    }));
  }

  isWait = (stepId: string) => this.#steps.get(stepId)?.isWait ?? false;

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

  #branchesInWords(stepId: string, node: NodeInStep): string | null {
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
