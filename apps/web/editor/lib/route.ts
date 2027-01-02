import {
  LIST_BOX_WIDTH,
  MIDDLE,
  NODE_LABEL_MAX_WIDTH,
  WAY_IN,
  WAY_OUT,
} from "./canvas-metrics";
import { halfNameOf, widthOf } from "./shown-name";
import { shapeOf, type Way } from "./ways";

/** How a line goes from one step to another: in straight parts with round bends. */

interface Point {
  x: number;
  y: number;
}

export interface Ends {
  from: Point;
  to: Point;
  /**
   * How far the line goes before it turns. Lines from one way out get the same, and
   * then look like one until they part. Without it, the line turns just before its
   * end.
   */
  turnAfter?: number;
  /** Other lines leave here too. They part at a sharp corner, where a dot is. */
  isShared?: boolean;
  /**
   * Half the width of the name below the step it leads to, or 0 if that step has
   * its name inside. A line that comes from below turns before the name begins.
   */
  nameAtEnd: number;
}

export interface Route {
  path: string;
  /** Only the part after its first bend. Before it, several lines may be one. */
  pathAfterTurn: string;
  /** Where the line turns first. */
  turn: Point;
  /** Its longest level part. */
  level: { from: number; to: number; y: number };
}

const BEND = 18;
/** Space between a line and a name. */
const CLEAR = 10;
/** The shortest way out of a step, and into one. */
const SHORTEST = 10;
/** With less, the line looks level, so it bends just before its end. */
const ALMOST_LEVEL = 29;
/** A line back to an earlier step passes this far below the steps. */
const BELOW = 110;

/** Between the turns of lines that leave one step. */
const LANE = 10;
/** A “+” at another way out of the same step, with its short line. */
const PLUS_END = 54;

/** A way out of a step, among all of its ways. */
export interface Exit {
  /** The name of the step. */
  name: string;
  ways: Way[];
  index: number;
  isDown: boolean;
  isShared: boolean;
}

/**
 * How far a line goes before it turns: past the name below its step, past the
 * name of its way out, and past the other ways out that it crosses. Lines of
 * several ways turn one after the other, so that they never cross.
 */
export function firstTurn({ name, ways, index, isDown, isShared }: Exit) {
  const lane = isDown || isShared ? ways.length - 1 - index : index;
  const shape = shapeOf(ways);
  if (shape === "list") return PLUS_END + lane * LANE;
  const nameOf = (way: Way | undefined) =>
    way?.name ? widthOf(way.name, 12) : 0;
  const own = nameOf(ways[index]);
  const crosses = shape === "fork" && isDown !== (index === 1);
  return (
    Math.max(
      28,
      halfNameOf(name) - WAY_OUT + CLEAR,
      own > 0 ? own + 18 : 0,
      crosses ? PLUS_END + nameOf(ways[1 - index]) : 0,
    ) +
    lane * LANE
  );
}

/** What a step needs on both sides of its middle, for its texts and its lines. */
export function roomOf(name: string, kind: string, ways: Way[]) {
  const text = Math.max(
    halfNameOf(name),
    Math.min(widthOf(kind, 12), NODE_LABEL_MAX_WIDTH) / 2,
  );
  if (shapeOf(ways) === "list") {
    const turns = PLUS_END + (ways.length - 1) * LANE;
    return { left: MIDDLE, right: LIST_BOX_WIDTH - MIDDLE + turns };
  }
  const turns = ways.map((_, index) =>
    firstTurn({ name, ways, index, isDown: index === 1, isShared: false }),
  );
  return {
    left: text,
    right: ways.length > 1 ? WAY_OUT + Math.max(...turns) + CLEAR : text,
  };
}

export function routeOf({
  from,
  to,
  turnAfter,
  isShared = false,
  nameAtEnd,
}: Ends): Route {
  const down = to.y - from.y;
  if (to.x - from.x < SHORTEST * 2) return routeBack(from, to);
  const fromBelow = down < -ALMOST_LEVEL && nameAtEnd > 0;
  const last = to.x - 16;
  const latest = fromBelow
    ? Math.min(last, to.x - WAY_IN - nameAtEnd - CLEAR)
    : last;
  const x = Math.max(
    from.x + SHORTEST,
    Math.min(from.x + (turnAfter ?? Number.POSITIVE_INFINITY), latest),
  );
  if (Math.abs(down) < 1) {
    return turnAfter === undefined
      ? join([from, { x: to.x, y: from.y }], from)
      : join([from, { x, y: from.y }, { x: to.x, y: from.y }], undefined, true);
  }
  const points = [from, { x, y: from.y }, { x, y: to.y }, to];
  return join(points, points[1], isShared);
}

/** Whether a line bends so little that it does so just before its end. */
export const isAlmostLevel = (from: Point, to: Point) =>
  Math.abs(to.y - from.y) <= ALMOST_LEVEL;

/** The step stands further left. The line goes around, clear of both names. */
function routeBack(from: Point, to: Point): Route {
  const right = from.x + 28;
  const left = to.x - 28;
  const apart = Math.abs(to.y - from.y);
  const lower = Math.max(from.y, to.y);
  const y = apart >= 150 ? lower - 44 : lower + BELOW;
  return join([
    from,
    { x: right, y: from.y },
    { x: right, y },
    { x: left, y },
    { x: left, y: to.y },
    to,
  ]);
}

function join(
  points: Point[],
  turn = points[1] as Point,
  isSharp = false,
): Route {
  const levels = points.slice(1).flatMap((end, index) => {
    const start = points[index] as Point;
    return start.y === end.y ? [{ from: start.x, to: end.x, y: end.y }] : [];
  });
  return {
    path: rounded(points, isSharp),
    pathAfterTurn: rounded(points.slice(points.length > 2 ? 1 : 0)),
    turn,
    level: levels.reduce((longest, one) =>
      Math.abs(one.to - one.from) > Math.abs(longest.to - longest.from)
        ? one
        : longest,
    ),
  };
}

function rounded(points: Point[], isSharp = false): string {
  const [first, ...rest] = points as [Point, ...Point[]];
  let path = `M${first.x} ${first.y}`;
  rest.forEach((point, index) => {
    const next = rest[index + 1];
    const before = points[index] as Point;
    if (!next) {
      path += `L${point.x} ${point.y}`;
      return;
    }
    if (isSharp && index === 0) {
      path += `L${point.x} ${point.y}`;
      return;
    }
    const bend = Math.min(
      BEND,
      lengthOf(before, point) / 2,
      lengthOf(point, next) / 2,
    );
    const start = towards(point, before, bend);
    const end = towards(point, next, bend);
    path += `L${start.x} ${start.y}Q${point.x} ${point.y} ${end.x} ${end.y}`;
  });
  return path;
}

const lengthOf = (a: Point, b: Point) => Math.hypot(b.x - a.x, b.y - a.y);

function towards(from: Point, to: Point, by: number): Point {
  const length = lengthOf(from, to) || 1;
  return {
    x: from.x + ((to.x - from.x) * by) / length,
    y: from.y + ((to.y - from.y) * by) / length,
  };
}
