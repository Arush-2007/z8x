import type { Edge } from "@xyflow/react";
import { autoLayoutNodes, type Placed, type Room, snap } from "./auto-layout";
import {
  CLOSE_PITCH,
  LIST_HEAD,
  LIST_PITCH,
  LIST_ROW,
  MIDDLE,
  SHAPE_TOP,
} from "./canvas-metrics";
import type { StepNode } from "./draft";
import { roomOf } from "./route";
import { WIDE_NAME, widthOfName } from "./shown-name";
import { listHeight, type Rows, shapeOf, type Way, wayOffset } from "./ways";

interface Options {
  waysFrom: (node: StepNode) => Way[];
  /** The second line below the name of a step. */
  kindOf: (node: StepNode) => string;
  canvas: { width: number; height: number };
}

/** A list, with the steps that stand level with its rows. */
interface List {
  ways: Way[];
  /** By row. Two rows cannot be level with the same step. */
  targets: string[][];
}

/** From the top of a list to the middle of a step at the same height. */
const TO_STEP = MIDDLE - SHAPE_TOP;

/** A list has other heights once its steps are placed, and they move with them. */
const ROUNDS = 6;

/**
 * Every step in its tidy place, in the shape of the canvas, or null if all of them
 * are there already. A list gets as high as the steps beside it, so that its lines
 * run straight.
 */
export function tidyNodes(
  { nodes, edges }: { nodes: StepNode[]; edges: Edge[] },
  { waysFrom, kindOf, canvas: { width, height } }: Options,
): StepNode[] | null {
  const waysOf = new Map(nodes.map((node) => [node.id, waysFrom(node)]));
  const rankOf = ({ source, sourceHandle = null }: Edge) =>
    waysOf.get(source)?.findIndex(({ id }) => id === sourceHandle) ?? 0;
  // From top to bottom, or the lines of a list would cross.
  const sorted = edges.toSorted((a, b) => rankOf(a) - rankOf(b));

  const lists = new Map<string, List>();
  for (const [id, ways] of waysOf) {
    if (shapeOf(ways) === "list") {
      lists.set(id, { ways, targets: targetsOf(id, ways, sorted) });
    }
  }
  const besideList = new Set(
    [...lists.values()].flatMap(({ targets }) => targets.flat()),
  );
  const rooms = new Map(
    nodes.map((node) => {
      const room = roomOf(
        node.data.name,
        kindOf(node),
        waysOf.get(node.id) ?? [],
      );
      return [
        node.id,
        besideList.has(node.id) && !lists.has(node.id)
          ? roomBesideList(node.data.name, room)
          : { ...room, pitch: CLOSE_PITCH },
      ];
    }),
  );

  const rowsAt = (placed: Placed[], isLast: boolean) => {
    const places = new Map(placed.map(({ id, position }) => [id, position]));
    return new Map(
      [...lists].map(([id, { targets }]) => {
        const downTo = (target: string) => {
          const from = places.get(id);
          const to = places.get(target);
          return from && to && to.x > from.x ? to.y - from.y + TO_STEP : null;
        };
        return [id, rowsOf(targets, downTo, isLast)];
      }),
    );
  };
  const place = (rows: Map<string, number[]>) => {
    const stretched = new Map(
      [...lists].map(([id, { ways }]) => [
        id,
        ways.map((way, at) => ({ ...way, down: rows.get(id)?.[at] ?? 0 })),
      ]),
    );
    return autoLayoutNodes(
      nodes.map(({ id, position, measured }) => {
        const ways = stretched.get(id);
        return {
          id,
          position,
          measured: ways
            ? { height: SHAPE_TOP * 2 + listHeight(ways) }
            : measured,
        };
      }),
      sorted.map((edge) => {
        const ways = stretched.get(edge.source);
        return {
          source: edge.source,
          target: edge.target,
          // A fork is almost level.
          offset: ways ? wayOffset(ways, Math.max(0, rankOf(edge))) : 0,
        };
      }),
      { aspectRatio: height > 0 ? width / height : undefined, rooms },
    );
  };

  let rows = new Map(
    [...lists].map(([id, { targets }]) => [
      id,
      rowsOf(targets, () => null, false),
    ]),
  );
  let placed = place(rows);
  for (let round = 0; round < ROUNDS && lists.size > 0; round++) {
    const next = rowsAt(placed, false);
    const isSettled = String([...next.values()]) === String([...rows.values()]);
    rows = next;
    if (isSettled) break;
    placed = place(rows);
  }
  rows = rowsAt(placed, true);

  let hasChanged = false;
  const tidy = nodes.map((node, index) => {
    const { id, data } = node;
    const position = placed[index]?.position ?? node.position;
    const saved: Rows | undefined =
      lists.get(id) &&
      Object.fromEntries(
        (lists.get(id)?.ways ?? []).map((way, at) => [
          way.id ?? "",
          rows.get(id)?.[at] ?? 0,
        ]),
      );
    const isSame =
      position === node.position &&
      JSON.stringify(saved) === JSON.stringify(data.rows);
    if (isSame) return node;
    hasChanged = true;
    const { rows: _, ...step } = data;
    return { ...node, position, data: saved ? { ...step, rows: saved } : step };
  });
  return hasChanged ? tidy : null;
}

/** The steps that each way out leads to. The first way keeps a shared one. */
function targetsOf(list: string, ways: Way[], edges: Edge[]): string[][] {
  const taken = new Set([list]);
  return ways.map(({ id }) =>
    edges.flatMap(({ source, sourceHandle = null, target }) => {
      if (source !== list || sourceHandle !== id || taken.has(target)) {
        return [];
      }
      taken.add(target);
      return [target];
    }),
  );
}

/** Its name stays in one line if it is short, so the next step can be closer. */
function roomBesideList(name: string, { left, right }: Room): Room {
  const wide = (Math.min(widthOfName(name), WIDE_NAME) / 2) * 1.5;
  return {
    left: Math.max(left, wide),
    right: Math.max(right, wide),
    pitch: widthOfName(name) <= WIDE_NAME ? LIST_PITCH : CLOSE_PITCH,
  };
}

/** As far down as a step can be, because tidy steps stand on a grid. */
const onGrid = (down: number) => snap(down - TO_STEP) + TO_STEP;

/**
 * How far down each row is: level with its step, and never too close to the one
 * above. A row without a step of its own stays low.
 */
function rowsOf(
  targets: string[][],
  downTo: (target: string) => number | null,
  isLast: boolean,
): number[] {
  let least = LIST_HEAD;
  /** How much too high all the steps are. The next round moves them. */
  let shift: number | null = isLast ? 0 : null;
  return targets.map((steps) => {
    const half =
      steps.length === 0 ? LIST_ROW / 2 : (steps.length * LIST_PITCH) / 2;
    const all = steps.flatMap((step) => downTo(step) ?? []);
    let down = steps.length === 0 ? least + half : onGrid(least + half);
    if (all.length > 0) {
      const wanted = all.reduce((sum, each) => sum + each, 0) / all.length;
      shift ??= Math.max(0, down - wanted);
      down = Math.max(down, Math.round(wanted + shift));
    }
    least = down + half;
    return down;
  });
}
