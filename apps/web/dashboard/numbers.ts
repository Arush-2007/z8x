import type { CountedLines } from "@z8x/adapters/postgres";
import type { Counted, NodeInStep } from "@z8x/core/node-format";

type Lines = Pick<
  CountedLines,
  "branch" | "kept" | "done" | "items" | "arrived"
>;

/** The kept value that a node counts by, such as whether a row is new. */
export const keptToCountBy = (node: NodeInStep): string | undefined =>
  (node.dashboard?.numbers ?? []).flatMap((one) =>
    "when" in one && one.when && "kept" in one.when ? one.when.kept : [],
  )[0];

type OfLines = Extract<
  Counted,
  { count: "done" | "items" | "arrived" | "left-out" }
>;
const isOfLines = (one: Counted): one is OfLines =>
  ["done", "items", "arrived", "left-out"].includes(one.count);

/** How often one of a node's numbers happened. */
export function numberOf(
  one: Counted,
  node: NodeInStep,
  lines: Lines[],
  /** For a number that counts different texts. */
  different: number,
): number {
  if (one.count === "different") return different;
  // The others are known only on the page of the step.
  if (!isOfLines(one)) return 0;
  const { when, count } = one;
  const failedBranch = node.dashboard?.failedWay?.branch;
  let sum = 0;
  for (const line of lines) {
    if (when && "kept" in when && line.kept !== when.is) continue;
    if (when && "branch" in when && line.branch !== when.branch) continue;
    if (count === "arrived") sum += line.arrived;
    else if (count === "items") sum += line.items;
    else if (count === "left-out") sum += line.arrived - line.items;
    else if (failedBranch === undefined || line.branch !== failedBranch)
      sum += line.done;
  }
  return Math.max(0, sum);
}

/** How many items took a branch, or how often the step did, if it makes many. */
export const onBranch = (node: NodeInStep, lines: Lines[], branch: string) =>
  lines.reduce((sum, line) => {
    if (line.branch !== branch) return sum;
    return sum + (node.items === "many" ? line.done : line.items);
  }, 0);

/**
 * Such as “3 rows changed”, or “8 rows added, 43 changed”. What did not happen is
 * left out. Null if nothing did.
 */
export function inWords(
  numbers: { one: Counted; number: number }[],
): string | null {
  const happened = numbers.filter(({ number }) => number > 0);
  if (happened.length === 0) return null;
  return happened
    .map(({ one, number }, index) => {
      const words = number === 1 ? one.one : one.many;
      return `${inFull(number)} ${index > 0 ? (one.short ?? words) : words}`;
    })
    .join(", ");
}

export const inFull = (number: number) => number.toLocaleString("en-IN");
