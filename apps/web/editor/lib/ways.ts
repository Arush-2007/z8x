import {
  FORK,
  LIST_HEAD,
  LIST_PITCH,
  LIST_ROW,
  MIDDLE,
  SHAPE_TOP,
} from "./canvas-metrics";
import type { Branch } from "./shown-check";

/** One way out of a step. */
export interface Way {
  /** What a line saves as its branch. Null for the only way of most steps. */
  id: string | null;
  /** What people read for it, or empty if the step has no other. */
  name: string;
  /** Draws the first two ways apart, where there are only a few. */
  colour: 1 | 2 | null;
  /** In a list: how far below its top the line leaves. */
  down: number;
  /** All ways of a folded list leave at the same place. */
  isFolded?: boolean;
}

/** How far down each way out of a list is, by its id, if the list is stretched. */
export type Rows = Record<string, number>;

const ONLY: Way[] = [{ id: null, name: "", colour: null, down: 0 }];

/** With more, two that have a colour would only look special. */
const MOST_COLOURED = 3;

/**
 * The ways out of a step, from top to bottom. A branch may be gone while a line
 * still leaves by it. It is drawn until the line is deleted, because nobody could
 * find the line otherwise.
 */
export function waysOf(
  branches: Branch[],
  drawn: Iterable<string | null | undefined> = [],
  { rows = {}, isFolded }: { rows?: Rows; isFolded?: boolean } = {},
): Way[] {
  const known = new Set(branches.map(({ id }) => id));
  const gone = [...new Set(drawn)].filter((id) => id && !known.has(id));
  const all = [
    ...branches,
    ...gone.map((id) => ({ id: id as string, name: "Deleted" })),
  ];
  if (all.length === 0) return ONLY;
  const downs = downsOf(all.map(({ id }) => rows[id]));
  return all.map(({ id, name }, index) => ({
    id,
    down: downs[index] ?? 0,
    name: all.length > 1 ? name : "",
    colour:
      all.length > 1 && all.length <= MOST_COLOURED && index < 2
        ? index === 0
          ? 1
          : 2
        : null,
    ...(isFolded && all.length > 2 && { isFolded }),
  }));
}

/** Rows that are new, or would touch the one above, go right below that one. */
function downsOf(wanted: (number | undefined)[]): number[] {
  let least = LIST_HEAD + LIST_ROW / 2;
  return wanted.map((down = 0) => {
    const at = Math.max(least, down);
    least = at + LIST_ROW;
    return at;
  });
}

/** Where the rows of a list end. The last one is as high as the one above it. */
export function listHeight(ways: Way[]): number {
  const [before = 0, last = 0] = ways.slice(-2).map(({ down }) => down);
  return last + Math.min((last - before) / 2, LIST_PITCH / 2);
}

/** How a step is drawn. It depends only on how many ways out it has. */
export const shapeOf = (ways: Way[]): "tab" | "fork" | "list" =>
  ways[0]?.isFolded
    ? "tab"
    : ways.length > 2
      ? "list"
      : ways.length === 2
        ? "fork"
        : "tab";

/** How far below the middle of the step a way out is. */
export function wayOffset(ways: Way[], index: number): number {
  if (ways[0]?.isFolded) return 0;
  if (ways.length > 2) return SHAPE_TOP + (ways[index]?.down ?? 0) - MIDDLE;
  if (ways.length === 2) return index === 0 ? -FORK : FORK;
  return 0;
}
