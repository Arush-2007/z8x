import type { Edge } from "@xyflow/react";
import type { WorkflowBox } from "@z8x/core/contracts";
import type { StepState, StepStates } from "../step-states";
import { MIDDLE, MIN_ZOOM, NODE_SIZE } from "./canvas-metrics";
import { widthOf } from "./shown-name";

/** Boxes around steps. Where a box is follows from its steps, so it is not saved. */

/** What a person can choose, with its name. A new box gets the next one. */
export const BOX_COLOURS: Record<WorkflowBox["colour"], string> = {
  teal: "Teal",
  purple: "Purple",
  blue: "Blue",
  amber: "Amber",
  rose: "Rose",
  slate: "Slate",
};
const colours = Object.keys(BOX_COLOURS) as WorkflowBox["colour"][];

interface Point {
  x: number;
  y: number;
}
export interface Rect extends Point {
  width: number;
  height: number;
}
export interface Placed {
  id: string;
  position: Point;
  measured?: { width?: number; height?: number };
}
export type Line = Pick<Edge, "id" | "source" | "target">;

/**
 * From the steps to the sides of an open box: their names, a “+” and its head. They
 * are on the grid of tidy steps, or a line into a box would have a small bend.
 */
const LEFT = 60;
const RIGHT = 70;
const ABOVE = 130;
const BELOW = 62;
export const FOLDED_HEIGHT = 74;
const FOLDED_WIDTH = { least: 236, most: 285, besideName: 96 };

export const countOf = (steps: number) =>
  `${steps} ${steps === 1 ? "step" : "steps"}`;

export const stepsIn = <Step extends Placed>(
  { steps }: WorkflowBox,
  nodes: Step[],
): Step[] => nodes.filter(({ id }) => steps.includes(id));

export const rectOfStep = ({ position, measured }: Placed): Rect => ({
  ...position,
  width: measured?.width ?? NODE_SIZE,
  height: measured?.height ?? NODE_SIZE,
});

/** What lies over the canvas above and below, and the share left free beside. */
const OVER = { top: 70, bottom: 150, beside: 0.08 };

/** Where the canvas has to be to show all of these in its middle. */
export function frameOf(
  rects: Rect[],
  area: { width: number; height: number },
  maxZoom: number,
): { x: number; y: number; zoom: number } {
  const left = Math.min(...rects.map(({ x }) => x));
  const top = Math.min(...rects.map(({ y }) => y));
  const right = Math.max(...rects.map(({ x, width }) => x + width));
  const bottom = Math.max(...rects.map(({ y, height }) => y + height));
  const high = area.height - OVER.top - OVER.bottom;
  const zoom = Math.max(
    MIN_ZOOM,
    Math.min(
      maxZoom,
      (area.width * (1 - 2 * OVER.beside)) / (right - left),
      high / (bottom - top),
    ),
  );
  return {
    x: area.width / 2 - ((left + right) / 2) * zoom,
    y: OVER.top + high / 2 - ((top + bottom) / 2) * zoom,
    zoom,
  };
}

/** Around all steps of a box. */
export function openRect(steps: Placed[]): Rect {
  const rights = steps.map(
    ({ position, measured }) => position.x + (measured?.width ?? NODE_SIZE),
  );
  const bottoms = steps.map(
    ({ position, measured }) => position.y + (measured?.height ?? NODE_SIZE),
  );
  const x = Math.min(...steps.map(({ position }) => position.x)) - LEFT;
  const y = Math.min(...steps.map(({ position }) => position.y)) - ABOVE;
  return {
    x,
    y,
    width: Math.max(...rights) + RIGHT - x,
    height: Math.max(...bottoms) + BELOW - y,
  };
}

/** The step that a box begins with: the first one that a line leads to. */
export function firstStep<Step extends Placed>(
  steps: Step[],
  edges: Line[],
): Step | undefined {
  const inside = new Set(steps.map(({ id }) => id));
  const entered = new Set(
    edges.flatMap(({ source, target }) =>
      inside.has(target) && !inside.has(source) ? [target] : [],
    ),
  );
  const leftmost = (all: Step[]) =>
    all.reduce<Step | undefined>(
      (best, step) =>
        best && best.position.x <= step.position.x ? best : step,
      undefined,
    );
  return leftmost(steps.filter(({ id }) => entered.has(id))) ?? leftmost(steps);
}

/** A folded box begins where the open one does, level with its first step. */
export function foldedRect(name: string, steps: Placed[], edges: Line[]): Rect {
  const { least, most, besideName } = FOLDED_WIDTH;
  const wanted = Math.ceil(widthOf(name, 16)) + besideName;
  const first = firstStep(steps, edges);
  return {
    x: openRect(steps).x,
    y: (first?.position.y ?? 0) + MIDDLE - FOLDED_HEIGHT / 2,
    width: Math.min(most, Math.max(least, wanted)),
    height: FOLDED_HEIGHT,
  };
}

export const rectOf = (box: WorkflowBox, steps: Placed[], edges: Line[]) =>
  box.isFolded ? foldedRect(box.name, steps, edges) : openRect(steps);

export const foldedBoxOf = (boxes: WorkflowBox[] | undefined, step: string) =>
  boxes?.find(({ isFolded, steps }) => isFolded && steps.includes(step));

interface Shown<Step, Joined extends Line> {
  nodes: Step[];
  edges: Joined[];
}

/** What a person sees: every folded box stands for its steps, like one step. */
export function seenOf<Step extends Placed, Joined extends Line>(
  { nodes, edges }: Shown<Step, Joined>,
  boxes: WorkflowBox[],
): Shown<Step, Joined> {
  const folded = boxes.filter(({ isFolded }) => isFolded);
  const boxOf = new Map(
    folded.flatMap(({ id, steps }) => steps.map((step) => [step, id])),
  );
  const seen = (id: string) => boxOf.get(id) ?? id;
  return {
    nodes: [
      ...nodes.filter(({ id }) => !boxOf.has(id)),
      ...folded.flatMap((box) => {
        const steps = stepsIn(box, nodes);
        const [first] = steps;
        if (!first) return [];
        const { x, y, ...measured } = foldedRect(box.name, steps, edges);
        return [{ ...first, id: box.id, position: { x, y }, measured }];
      }),
    ],
    edges: edges
      .filter(({ source, target }) => {
        const box = boxOf.get(source);
        return !box || box !== boxOf.get(target);
      })
      .map((edge) => ({
        ...edge,
        source: seen(edge.source),
        target: seen(edge.target),
      })),
  };
}

/** From the top of a step to the top of a folded box with the same middle. */
const STEP_TOP = MIDDLE - FOLDED_HEIGHT / 2;

/**
 * Adds a step to what a person sees, where a folded box takes up the place of its
 * steps. A box that has to move takes its steps with it. `ends` are the two steps
 * that new lines lead from and to, where they would lead from or to a box.
 */
export function throughBoxes<Step extends Placed, Joined extends Line>(
  canvas: Shown<Step, Joined>,
  boxes: WorkflowBox[],
  ends: { source?: string; target?: string },
  add: (seen: Shown<Step, Joined>) => Shown<Step, Joined>,
  lineOf: (line: Joined) => Joined,
): Shown<Step, Joined> {
  const seen = seenOf(canvas, boxes);
  // As high as a step with the same middle, so that the new one stands beside it.
  const level = (by: number, ids: Set<string>) => (step: Step) =>
    ids.has(step.id)
      ? { ...step, position: { ...step.position, y: step.position.y + by } }
      : step;
  const boxIds = new Set(boxes.map(({ id }) => id));
  const before = seen.nodes.map(level(-STEP_TOP, boxIds));
  const next = add({ nodes: before, edges: seen.edges });

  const moved = new Map(next.nodes.map((node) => [node.id, node]));
  for (const box of boxes) {
    const from = before.find(({ id }) => id === box.id)?.position.x;
    const to = moved.get(box.id)?.position.x;
    moved.delete(box.id);
    if (from === undefined || to === undefined || from === to) continue;
    for (const step of stepsIn(box, canvas.nodes)) {
      const { x, y } = step.position;
      moved.set(step.id, { ...step, position: { x: x + to - from, y } });
    }
  }
  const nodes = canvas.nodes.map((node) => moved.get(node.id) ?? node);
  const known = new Set(canvas.nodes.map(({ id }) => id));
  const lines = new Map(canvas.edges.map((edge) => [edge.id, edge]));
  const stay = new Set(next.edges.map(({ id }) => id));
  const gone = new Set(
    seen.edges.flatMap(({ id }) => (stay.has(id) ? [] : [id])),
  );
  const added = next.edges
    .filter(({ id }) => !lines.has(id))
    .map((edge) =>
      lineOf({
        ...edge,
        source: boxIds.has(edge.source)
          ? (ends.source ?? edge.source)
          : edge.source,
        target: boxIds.has(edge.target)
          ? (ends.target ?? edge.target)
          : edge.target,
      }),
    );
  return {
    nodes: [
      ...nodes,
      ...[...moved.values()].filter(({ id }) => !known.has(id)),
    ],
    // In the place of the old line, because the order of lines is saved.
    edges: [
      ...canvas.edges.flatMap((edge) => (gone.has(edge.id) ? added : [edge])),
      ...(gone.size === 0 ? added : []),
    ],
  };
}

/** Where a line begins and ends instead. Null for a line that nobody sees. */
export type MovedEnds = { from?: Point; to?: Point } | null;

/** The lines that begin or end in a folded box. */
export function movedLines(
  { nodes, edges }: { nodes: Placed[]; edges: Line[] },
  boxes: WorkflowBox[],
): Record<string, MovedEnds> {
  const rects = new Map<string, Rect>();
  const boxOf = new Map<string, string>();
  for (const box of boxes) {
    const steps = box.isFolded ? stepsIn(box, nodes) : [];
    if (steps.length === 0) continue;
    rects.set(box.id, foldedRect(box.name, steps, edges));
    for (const step of box.steps) boxOf.set(step, box.id);
  }
  const moved: Record<string, MovedEnds> = {};
  for (const { id, source, target } of edges) {
    const start = boxOf.get(source);
    const end = boxOf.get(target);
    if (!start && !end) continue;
    const from = rects.get(start ?? "");
    const to = rects.get(end ?? "");
    moved[id] =
      start === end
        ? null
        : {
            ...(from && {
              from: { x: from.x + from.width, y: from.y + from.height / 2 },
            }),
            ...(to && { to: { x: to.x, y: to.y + to.height / 2 } }),
          };
  }
  return moved;
}

/** Puts steps in a box of their own. They leave the boxes they were in. */
export function grouped(
  boxes: WorkflowBox[] | undefined = [],
  steps: string[],
  id: string,
): WorkflowBox[] {
  const names = new Set(boxes.map(({ name }) => name));
  let number = 1;
  while (names.has(`Box ${number}`)) number++;
  // The colour that is used least, and of those the first.
  const uses = (colour: string) =>
    boxes.filter((box) => box.colour === colour).length;
  const colour = colours.reduce((best, each) =>
    uses(each) < uses(best) ? each : best,
  );
  const left = boxes.flatMap((box) => {
    const others = box.steps.filter((step) => !steps.includes(step));
    return others.length > 0 ? [{ ...box, steps: others }] : [];
  });
  return [
    ...left,
    { id, name: `Box ${number}`, colour, isFolded: false, steps },
  ];
}

/** The box that a new step between these two belongs to. */
export const sharedBox = (
  boxes: WorkflowBox[] | undefined,
  source: string,
  target?: string,
): WorkflowBox | undefined =>
  boxes?.find(
    ({ isFolded, steps }) =>
      !isFolded &&
      steps.includes(source) &&
      (target === undefined || steps.includes(target)),
  );

/** What matters most of all that is true for the steps of a folded box. */
export function boxStatus(
  steps: string[],
  states: StepStates,
  hasProblem: (step: string) => boolean,
): { state: StepState | "problem"; text: string } {
  const count = (state: StepState) =>
    steps.filter((step) => states[step] === state).length;
  const all: [StepState | "problem", number, string][] = [
    ["error", count("error"), "failed"],
    ["waiting", count("waiting"), "waiting"],
    ["loading", count("loading"), "running"],
    ["problem", steps.filter(hasProblem).length, "not set up"],
    ["success", count("success"), "done"],
  ];
  const first = all.find(([, number]) => number > 0);
  if (first) return { state: first[0], text: `${first[1]} ${first[2]}` };
  return count("skipped") === steps.length
    ? { state: "skipped", text: "Skipped" }
    : { state: "initial", text: "" };
}
