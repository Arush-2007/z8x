import type { Edge } from "@xyflow/react";
import { nextStepName } from "@z8x/core/references";
import { NODE_SIZE } from "./canvas-metrics";
import { lineOf, type StepNode } from "./draft";
import type { Canvas } from "./place-step";
import type { Branch } from "./shown-check";

/** Steps as they are copied, with the lines between them. */
export interface CopiedSteps {
  nodes: Pick<StepNode, "id" | "position" | "data">[];
  edges: Pick<Edge, "source" | "sourceHandle" | "target">[];
  /** The ways out of each step, by its id. */
  branches: Record<string, Branch[]>;
}

/**
 * Adds copies to the canvas. They are selected instead of what was, keep the lines
 * between them, and each gets a name of its own. Returns null if there is nothing
 * to add.
 */
export function addCopies(
  canvas: Canvas,
  copied: CopiedSteps,
  {
    by,
    usedNames,
    makeId = () => crypto.randomUUID(),
  }: {
    /** How far from the originals. */
    by: { x: number; y: number };
    usedNames: Iterable<string>;
    makeId?: () => string;
  },
): (Canvas & { branches: Record<string, Branch[]> }) | null {
  if (copied.nodes.length === 0) return null;
  const names = new Set(usedNames);
  const copyOf = new Map<string, string>();
  const branches: Record<string, Branch[]> = {};
  const copies = copied.nodes.map(({ id, position, data }): StepNode => {
    const name = nextStepName(data.type, names);
    names.add(name);
    const copy = makeId();
    copyOf.set(id, copy);
    branches[copy] = copied.branches[id] ?? [];
    return {
      id: copy,
      type: "step",
      position: { x: position.x + by.x, y: position.y + by.y },
      data: { ...data, name },
      selected: true,
    };
  });
  return {
    nodes: [
      ...canvas.nodes.map((node) =>
        node.selected ? { ...node, selected: false } : node,
      ),
      ...copies,
    ],
    edges: [
      ...canvas.edges,
      ...copied.edges.flatMap(({ source, sourceHandle = null, target }) => {
        const from = copyOf.get(source);
        const to = copyOf.get(target);
        return from && to ? [lineOf(from, sourceHandle, to)] : [];
      }),
    ],
    branches,
  };
}

/** How far copies lie from the originals, or from earlier copies. */
const NEXT = 40;

/**
 * How far to move copied steps, so that their middle is at the pointer. Without a
 * pointer, they lie beside the originals.
 */
export function pasteBy(
  { nodes }: Pick<Canvas, "nodes">,
  copied: CopiedSteps["nodes"],
  pointer: { x: number; y: number } | null,
): { x: number; y: number } {
  const middle = (axis: "x" | "y") => {
    const places = copied.map(({ position }) => position[axis]);
    return (Math.min(...places) + Math.max(...places) + NODE_SIZE) / 2;
  };
  let by = pointer
    ? {
        x: Math.round(pointer.x - middle("x")),
        y: Math.round(pointer.y - middle("y")),
      }
    : { x: NEXT, y: NEXT };
  const isCovering = () =>
    copied.some(({ position: { x, y } }) =>
      nodes.some(
        ({ position }) => position.x === x + by.x && position.y === y + by.y,
      ),
    );
  while (isCovering()) by = { x: by.x + NEXT, y: by.y + NEXT };
  return by;
}

/**
 * Adds steps that were copied here or in another workflow. Left out are those that
 * this version does not know, and a second trigger that is started by hand.
 */
export function paste(
  text: string,
  pointer: { x: number; y: number } | null,
  canvas: Canvas,
  {
    nodeOf,
    usedNames,
  }: {
    nodeOf: (data: StepNode["data"]) => { start?: unknown } | undefined;
    usedNames: Iterable<string>;
  },
) {
  const copied = readCopied(text);
  const isManual = ({ data }: Pick<StepNode, "data">) =>
    nodeOf(data)?.start === "manual";
  const hasManual = canvas.nodes.some(isManual);
  const nodes = (copied?.nodes ?? []).filter(
    (node) => nodeOf(node.data) && !(hasManual && isManual(node)),
  );
  return {
    next:
      copied &&
      addCopies(
        canvas,
        { ...copied, nodes },
        { by: pasteBy(canvas, nodes, pointer), usedNames },
      ),
    isSecondManual: hasManual && Boolean(copied?.nodes.some(isManual)),
  };
}

/** Steps that came from the clipboard. Anything may be in there. */
export function readCopied(text: string): CopiedSteps | null {
  try {
    const { nodes, edges, branches } = JSON.parse(text) as CopiedSteps;
    const areSteps =
      Array.isArray(nodes) &&
      Array.isArray(edges) &&
      typeof branches === "object" &&
      nodes.every(
        ({ id, position, data }) =>
          typeof id === "string" &&
          Number.isFinite(position.x) &&
          Number.isFinite(position.y) &&
          typeof data.type === "string" &&
          typeof data.settings === "object",
      );
    return areSteps ? { nodes, edges, branches: branches ?? {} } : null;
  } catch {
    return null;
  }
}
