import { FORK, rowOffset } from "./canvas-metrics";
import type { Branch } from "./shown-check";

/** One way out of a step. */
export interface Way {
  /** What a line saves as its branch. Null for the only way of most steps. */
  id: string | null;
  /** What people read for it, or empty if the step has no other. */
  name: string;
  /** Draws the first two ways apart, where there are only a few. */
  colour: 1 | 2 | null;
}

const ONLY: Way[] = [{ id: null, name: "", colour: null }];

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
): Way[] {
  const known = new Set(branches.map(({ id }) => id));
  const gone = [...new Set(drawn)].filter((id) => id && !known.has(id));
  const all = [
    ...branches,
    ...gone.map((id) => ({ id: id as string, name: "Deleted" })),
  ];
  if (all.length === 0) return ONLY;
  return all.map(({ id, name }, index) => ({
    id,
    name: all.length > 1 ? name : "",
    colour:
      all.length > 1 && all.length <= MOST_COLOURED && index < 2
        ? index === 0
          ? 1
          : 2
        : null,
  }));
}

/** How a step is drawn. It depends only on how many ways out it has. */
export const shapeOf = (ways: Way[]): "tab" | "fork" | "list" =>
  ways.length > 2 ? "list" : ways.length === 2 ? "fork" : "tab";

/** How far below the middle of the step a way out is. */
export function wayOffset(ways: number, index: number): number {
  if (ways > 2) return rowOffset(index);
  if (ways === 2) return index === 0 ? -FORK : FORK;
  return 0;
}
