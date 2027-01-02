import type { Edge } from "@xyflow/react";
import { autoLayoutNodes, layoutChanged, type Room } from "./auto-layout";
import type { StepNode } from "./draft";
import { roomOf } from "./route";
import { shapeOf, type Way, wayOffset } from "./ways";

/**
 * Every step in its tidy place, in the shape of the canvas, or null if all of them
 * are there already.
 */
export function tidyNodes(
  { nodes, edges }: { nodes: StepNode[]; edges: Edge[] },
  {
    waysFrom,
    kindOf,
    canvas: { width, height },
  }: {
    waysFrom: (node: StepNode) => Way[];
    /** The second line below the name of a step. */
    kindOf: (node: StepNode) => string;
    canvas: { width: number; height: number };
  },
): StepNode[] | null {
  const rooms = new Map<string, Room>();
  /** How far below the middle of a list each of its lines begins. */
  const rows = new Map<string, Map<string | null, number>>();
  for (const node of nodes) {
    const ways = waysFrom(node);
    rooms.set(node.id, roomOf(node.data.name, kindOf(node), ways));
    // A fork is almost level.
    if (shapeOf(ways) !== "list") continue;
    rows.set(
      node.id,
      new Map(ways.map(({ id }, at) => [id, wayOffset(ways.length, at)])),
    );
  }
  const joins = edges.map(({ source, target, sourceHandle = null }) => ({
    source,
    target,
    offset: rows.get(source)?.get(sourceHandle) ?? 0,
  }));
  const next = autoLayoutNodes(nodes, joins, {
    aspectRatio: height > 0 ? width / height : undefined,
    rooms,
  });
  return layoutChanged(nodes, next) ? next : null;
}
