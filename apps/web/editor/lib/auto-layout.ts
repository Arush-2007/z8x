import {
  MIDDLE,
  NODE_LABEL_MAX_WIDTH,
  NODE_SIZE,
  ROW_PITCH,
} from "./canvas-metrics";

/**
 * The tidy layout. A workflow goes from left to right: a step's column says how
 * many steps come before it, and its row is a free place in that column.
 */

export interface Place {
  x: number;
  y: number;
}

export interface Placed {
  id: string;
  position: Place;
  /** What React Flow measured. Without it, the step has the usual size. */
  measured?: { width?: number; height?: number };
}

/** What a step needs on both sides of its middle, for its texts and its lines. */
export interface Room {
  left: number;
  right: number;
  /** From its row to the next one, if that may be closer than usual. */
  pitch?: number;
}

export interface Join {
  source: string;
  target: string;
  /** How far below the middle of its step the line begins, such as in a list. */
  offset?: number;
}

/** What a step takes up: to both sides of its middle, and below the usual step. */
interface Size extends Room {
  extraHeight: number;
}
/** Nobody knows its name here, so it may be as long as a name can be. */
const LONG_NAME: Room = {
  left: NODE_LABEL_MAX_WIDTH / 2,
  right: NODE_LABEL_MAX_WIDTH / 2,
};
const USUAL: Size = { ...LONG_NAME, extraHeight: 0 };

/** Between the names of two steps in a row. */
const NAME_GAP = 16;
/** From one step to the next, however short their names are. */
const CLOSEST = 140;

/** Between two parts that no line joins. */
const COMPONENT_GAP = 120;

/**
 * How often steps are pulled towards their neighbours. It is a fixed number, so
 * that the same workflow always gets the same layout.
 */
const REFINEMENT_PASSES = 4;

/** Tidy places are multiples of this. Steps moved by hand can be anywhere. */
const GRID = 10;
export const snap = (value: number) => Math.round(value / GRID) * GRID;

const mean = (values: number[]) =>
  values.reduce((sum, value) => sum + value, 0) / values.length;

interface Graph {
  children: Map<string, string[]>;
  parents: Map<string, string[]>;
  /** Of the line between two steps, by `source target`. */
  offsets: Map<string, number>;
  sizes: Map<string, Size>;
  /** The places that `holdPlaces` keeps free. No step has such an id. */
  held: Set<string>;
}

/**
 * Leaves out lines to steps that do not exist, lines from a step to itself, and
 * second lines between the same two steps, which two branches may draw.
 */
function buildGraph(
  items: Placed[],
  joins: Join[],
  rooms: ReadonlyMap<string, Room> | undefined,
): Graph {
  const ids = items.map(({ id }) => id);
  const children = new Map<string, string[]>(ids.map((id) => [id, []]));
  const parents = new Map<string, string[]>(ids.map((id) => [id, []]));
  const offsets = new Map<string, number>();
  for (const { source, target, offset = 0 } of joins) {
    if (source === target || !parents.has(target)) continue;
    const after = children.get(source);
    if (!after || after.includes(target)) continue;
    after.push(target);
    parents.get(target)?.push(source);
    offsets.set(`${source} ${target}`, offset);
  }
  const sizes = new Map(
    items.map(({ id, measured }) => [
      id,
      {
        ...(rooms?.get(id) ?? LONG_NAME),
        extraHeight: Math.max(0, (measured?.height ?? 0) - NODE_SIZE),
      },
    ]),
  );
  return { children, parents, offsets, sizes, held: new Set() };
}

/**
 * The column of each step: the longest way to it, so that every line points
 * forward. Steps in a loop come one column after the last step before the loop.
 */
function assignLayers(ids: string[], graph: Graph): Map<string, number> {
  const layer = new Map(ids.map((id) => [id, 0]));
  const waitsFor = new Map(
    ids.map((id) => [id, graph.parents.get(id)?.length ?? 0]),
  );
  const at = (id: string) => layer.get(id) ?? 0;

  const resolved = new Set(ids.filter((id) => waitsFor.get(id) === 0));
  // A set also visits what is added to it on the way.
  for (const id of resolved) {
    for (const child of graph.children.get(id) ?? []) {
      layer.set(child, Math.max(at(child), at(id) + 1));
      const left = (waitsFor.get(child) ?? 0) - 1;
      waitsFor.set(child, left);
      if (left === 0) resolved.add(child);
    }
  }
  for (const id of ids) {
    if (resolved.has(id)) continue;
    const before = (graph.parents.get(id) ?? []).filter((parent) =>
      resolved.has(parent),
    );
    layer.set(id, before.length === 0 ? 0 : Math.max(...before.map(at)) + 1);
  }
  return layer;
}

/** How much lower than a step a line is that only passes through a column. */
const HELD: Size = { left: 0, right: 0, extraHeight: -40 };

/**
 * A line that passes a column holds a place there, as if a step stood in it.
 * Otherwise it would run through the step that is in its way.
 */
function holdPlaces(graph: Graph, layer: Map<string, number>) {
  const { children, parents, offsets, sizes, held } = graph;
  const at = (id: string) => layer.get(id) ?? 0;
  const replace = (ids: string[] | undefined, old: string, id: string) => {
    ids?.splice(ids.indexOf(old), 1, id);
  };
  for (const source of [...children.keys()]) {
    for (const target of [...(children.get(source) ?? [])]) {
      let before = source;
      for (let depth = at(source) + 1; depth < at(target); depth++) {
        const id = `held ${held.size}`;
        held.add(id);
        layer.set(id, depth);
        sizes.set(id, HELD);
        replace(children.get(before), target, id);
        replace(parents.get(target), before, id);
        children.set(id, [target]);
        parents.set(id, [before]);
        offsets.set(`${before} ${id}`, offsets.get(`${before} ${target}`) ?? 0);
        before = id;
      }
    }
  }
}

/** The parts that no line joins. Each gets its own band. */
function findComponents(ids: string[], graph: Graph): string[][] {
  const seen = new Set<string>();
  const components: string[][] = [];
  for (const start of ids) {
    if (seen.has(start)) continue;
    seen.add(start);
    const members: string[] = [];
    const toVisit = [start];
    for (let id = toVisit.pop(); id !== undefined; id = toVisit.pop()) {
      members.push(id);
      for (const next of [
        ...(graph.children.get(id) ?? []),
        ...(graph.parents.get(id) ?? []),
      ]) {
        if (seen.has(next)) continue;
        seen.add(next);
        toVisit.push(next);
      }
    }
    components.push(members);
  }
  return components;
}

/**
 * The order in each column, found by following each branch to its end. Branches
 * then lie below each other and do not cross.
 */
function seedOrder(
  members: string[],
  graph: Graph,
  layer: Map<string, number>,
): Map<number, string[]> {
  const byLayer = new Map<number, string[]>();
  const placed = new Set<string>();
  const visit = (id: string) => {
    if (placed.has(id)) return;
    placed.add(id);
    const depth = layer.get(id) ?? 0;
    const row = byLayer.get(depth);
    if (row) row.push(id);
    else byLayer.set(depth, [id]);
    for (const child of graph.children.get(id) ?? []) visit(child);
  };
  for (const id of members) {
    if (graph.parents.get(id)?.length === 0) visit(id);
  }
  for (const id of members) visit(id);
  return byLayer;
}

/**
 * Puts each step of a column where it wants to be, but never closer than a row to
 * the one above. Then the column moves as a whole, so that three steps after one
 * end up evenly around it.
 */
function placeColumn(
  order: string[],
  ideal: Map<string, number>,
  y: Map<string, number>,
  { sizes, held }: Graph,
) {
  const rowOf = (id: string | undefined) =>
    (sizes.get(id ?? "")?.pitch ?? ROW_PITCH) +
    (sizes.get(id ?? "") ?? USUAL).extraHeight;
  const wanted = order.map((id) => ideal.get(id) ?? y.get(id) ?? 0);
  const placed: number[] = [];
  for (const [index, target] of wanted.entries()) {
    const above = placed.at(-1);
    placed.push(
      above === undefined
        ? target
        : Math.max(target, above + rowOf(order[index - 1])),
    );
  }
  // A line that passes stays level, and the steps make room for it.
  const counted = order.flatMap((id, index) => (held.has(id) ? [index] : []));
  const all = counted.length > 0 ? counted : [...order.keys()];
  const shift =
    mean(all.map((index) => wanted[index] ?? 0)) -
    mean(all.map((index) => placed[index] ?? 0));
  order.forEach((id, index) => {
    y.set(id, (placed[index] ?? 0) + shift);
  });
}

/** Lays out one part. Its first column is at 0. */
function layoutComponent(
  members: string[],
  graph: Graph,
  layer: Map<string, number>,
): Map<string, Place> {
  const byLayer = seedOrder(members, graph, layer);
  const depths = [...byLayer.keys()].sort((a, b) => a - b);

  const y = new Map<string, number>();
  for (const order of byLayer.values()) {
    order.forEach((id, index) => {
      y.set(id, index * ROW_PITCH);
    });
  }

  /** The height of a neighbour at which the line between the two is level. */
  const levelWith = (id: string, other: string, isParent: boolean) =>
    (y.get(other) ?? 0) +
    (isParent
      ? (graph.offsets.get(`${other} ${id}`) ?? 0)
      : -(graph.offsets.get(`${id} ${other}`) ?? 0));
  const pull = (depth: number, towards: "parents" | "children") => {
    const order = byLayer.get(depth) ?? [];
    const ideal = new Map<string, number>();
    for (const id of order) {
      const all = graph[towards].get(id) ?? [];
      const passing = all.filter((other) => graph.held.has(other));
      const neighbours = passing.length > 0 ? passing : all;
      if (neighbours.length > 0) {
        ideal.set(
          id,
          mean(
            neighbours.map((other) =>
              levelWith(id, other, towards === "parents"),
            ),
          ),
        );
      }
    }
    placeColumn(order, ideal, y, graph);
  };
  for (let pass = 0; pass < REFINEMENT_PASSES; pass++) {
    for (const depth of depths) pull(depth, "parents");
    for (const depth of depths.toReversed()) pull(depth, "children");
  }

  const columns = new Map<number, number>();
  let x = 0;
  for (const depth of depths) {
    columns.set(depth, x);
    const most = (at: number, side: "left" | "right") =>
      Math.max(
        MIDDLE,
        ...(byLayer.get(at) ?? []).map(
          (id) => (graph.sizes.get(id) ?? USUAL)[side],
        ),
      );
    const needed = most(depth, "right") + NAME_GAP + most(depth + 1, "left");
    x += Math.max(CLOSEST, Math.ceil(needed / GRID) * GRID);
  }
  return new Map(
    members
      .filter((id) => !graph.held.has(id))
      .map((id) => [
        id,
        {
          x: columns.get(layer.get(id) ?? 0) ?? 0,
          y: y.get(id) ?? 0,
        },
      ]),
  );
}

/** A single column cannot be spread, so spreading has an end. */
const MAX_STRETCH = 1.6;

/**
 * Spreads the columns until the workflow has the shape of the canvas. A tall
 * workflow would otherwise be a narrow strip in the middle. Only the tallest part
 * counts, so that a few loose steps do not pull the workflow apart. Columns never
 * come closer, because their names would touch.
 */
function stretchToAspect(
  places: Map<string, Place>,
  aspectRatio: number,
  tallest: number,
) {
  if (!Number.isFinite(aspectRatio) || aspectRatio <= 0) return;
  const xs = [...places.values()].map(({ x }) => x);
  const left = Math.min(...xs);
  const span = Math.max(...xs) - left;
  if (span === 0) return;
  const factor = Math.min(
    Math.max((aspectRatio * (tallest + NODE_SIZE) - NODE_SIZE) / span, 1),
    MAX_STRETCH,
  );
  for (const [id, { x, y }] of places) {
    places.set(id, { x: snap(left + (x - left) * factor), y });
  }
}

/**
 * Gives every step its tidy place. A step that is already there comes back as the
 * same object, so a tidy canvas does not change.
 *
 * @param aspectRatio the canvas's width divided by its height. Without it, the
 * columns are not spread.
 */
export function autoLayoutNodes<Item extends Placed>(
  items: Item[],
  joins: Join[],
  {
    aspectRatio,
    rooms,
  }: { aspectRatio?: number; rooms?: ReadonlyMap<string, Room> } = {},
): Item[] {
  if (items.length === 0) return items;
  const ids = items.map(({ id }) => id);
  const graph = buildGraph(items, joins, rooms);
  const layer = assignLayers(ids, graph);
  holdPlaces(graph, layer);

  const places = new Map<string, Place>();
  let below = 0;
  let tallest = 0;
  for (const members of findComponents(ids, graph)) {
    const component = layoutComponent(members, graph, layer);
    const top = Math.min(...[...component.values()].map(({ y }) => y));
    const bottom = Math.max(
      ...[...component].map(
        ([id, { y }]) => y + (graph.sizes.get(id) ?? USUAL).extraHeight,
      ),
    );
    const height = bottom - top;
    tallest = Math.max(tallest, height);
    for (const [id, { x, y }] of component) {
      places.set(id, { x: snap(x), y: snap(y - top + below) });
    }
    below += height + ROW_PITCH + COMPONENT_GAP;
  }
  if (aspectRatio !== undefined) stretchToAspect(places, aspectRatio, tallest);

  return items.map((item) => {
    const place = places.get(item.id);
    if (
      !place ||
      (item.position.x === place.x && item.position.y === place.y)
    ) {
      return item;
    }
    return { ...item, position: place };
  });
}

/** Whether `autoLayoutNodes` moved anything. */
export const layoutChanged = (before: Placed[], after: Placed[]): boolean =>
  after.some((item, index) => item !== before[index]);
