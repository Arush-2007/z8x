import type { Edge } from "@xyflow/react";
import { NODE_LABEL_MAX_WIDTH, NODE_SIZE, STEP_PITCH } from "./canvas-metrics";
import { lineOf, type StepNode } from "./draft";

/** Where a new step goes, and which lines lead to it and on from it. */

export interface Canvas {
  nodes: StepNode[];
  edges: Edge[];
}

/** The way out of a step that the new one continues. */
export interface From {
  id: string;
  branch: string | null;
  /** How far below the middle of its step this way out is. */
  offset: number;
}

/** What a step takes up with its name, which stands out on both sides. */
const NAME_SIDE = (NODE_LABEL_MAX_WIDTH - NODE_SIZE) / 2;
const WITH_NAME = NODE_SIZE + 44;
/** How far a step is moved down at once to look for a free place. */
const DOWN = 20;

const widthOf = ({ measured }: StepNode) => measured?.width ?? NODE_SIZE;
const heightOf = ({ measured }: StepNode) => measured?.height ?? NODE_SIZE;
/** Where the next step to the right of this one stands. */
const nextTo = (node: StepNode) =>
  node.position.x + widthOf(node) + STEP_PITCH - NODE_SIZE;

/**
 * Puts a step into a line. Without enough room, only the steps after it on the
 * same path move, all by the same amount. It continues by `wayOn`.
 */
export function insertInLine(
  { nodes, edges }: Canvas,
  lineId: string,
  step: StepNode,
  wayOn: string | null,
): Canvas {
  const line = edges.find(({ id }) => id === lineId);
  const source = nodes.find(({ id }) => id === line?.source);
  const target = nodes.find(({ id }) => id === line?.target);
  if (!line || !source || !target) return { nodes, edges };

  const first = nextTo(source);
  const isAhead = target.position.x >= source.position.x + widthOf(source);
  const missing = isAhead
    ? Math.max(0, first + STEP_PITCH - target.position.x)
    : 0;
  const moving = missing > 0 ? stepsFrom(target.id, edges) : new Set<string>();
  const between =
    (source.position.x + widthOf(source) + target.position.x - NODE_SIZE) / 2;
  const placed = {
    ...step,
    position: {
      x: Math.round(isAhead ? Math.max(first, between) : first),
      y: isAhead ? target.position.y : source.position.y,
    },
  };
  return {
    nodes: [
      ...nodes.map((node) =>
        moving.has(node.id)
          ? {
              ...node,
              position: { ...node.position, x: node.position.x + missing },
            }
          : node,
      ),
      placed,
    ],
    // In the place of the old line, because the order of lines is saved.
    edges: edges.flatMap((edge) =>
      edge.id === lineId
        ? [
            lineOf(line.source, line.sourceHandle ?? null, step.id),
            lineOf(step.id, wayOn, line.target),
          ]
        : [edge],
    ),
  };
}

/** Puts a step behind a way out, in the next free place. */
export function addAfter(
  { nodes, edges }: Canvas,
  { id, branch, offset }: From,
  step: StepNode,
): Canvas {
  const source = nodes.find((node) => node.id === id);
  if (!source) return { nodes, edges };
  const position = freePlace(nodes, {
    x: nextTo(source),
    // The lower way of a fork leads down, and the others go on as they are.
    y: source.position.y + Math.round(offset),
  });
  return {
    nodes: [...nodes, { ...step, position }],
    edges: [...edges, lineOf(id, branch, step.id)],
  };
}

/**
 * This place, or the first one below it that covers no other step. A step on one of
 * these lines would look as if it belonged to it, so it goes below them too.
 */
export function freePlace(
  nodes: StepNode[],
  { x, y }: { x: number; y: number },
  lines: Edge[] = [],
): { x: number; y: number } {
  const places = new Map(nodes.map((node) => [node.id, node]));
  const areas = lines.flatMap(({ source, target }) => {
    const from = places.get(source);
    const to = places.get(target);
    if (!from || !to) return [];
    const ends = [from.position.x + widthOf(from), to.position.x];
    return {
      left: Math.min(...ends),
      right: Math.max(...ends),
      top: Math.min(from.position.y, to.position.y) + NODE_SIZE / 2,
      bottom: Math.max(
        from.position.y + heightOf(from) - NODE_SIZE / 2,
        to.position.y + NODE_SIZE / 2,
      ),
    };
  });
  const isTaken = (at: number) =>
    areas.some(
      ({ left, right, top, bottom }) =>
        x - NAME_SIDE < right &&
        x + NODE_SIZE + NAME_SIDE > left &&
        at < bottom + DOWN &&
        at + WITH_NAME > top,
    ) ||
    nodes.some(
      (node) =>
        x - NAME_SIDE < node.position.x + widthOf(node) + NAME_SIDE &&
        x + NODE_SIZE + NAME_SIDE > node.position.x - NAME_SIDE &&
        at < node.position.y + heightOf(node) + WITH_NAME - NODE_SIZE &&
        at + WITH_NAME > node.position.y,
    );
  let free = y;
  while (isTaken(free)) free += DOWN;
  return { x, y: free };
}

/** The step and every step that runs after it. */
function stepsFrom(id: string, edges: Edge[]): Set<string> {
  const reached = new Set([id]);
  // A set also visits what is added to it on the way.
  for (const step of reached) {
    for (const { source, target } of edges) {
      if (source === step) reached.add(target);
    }
  }
  return reached;
}
