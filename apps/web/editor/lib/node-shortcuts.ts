import type { Edge } from "@xyflow/react";
import { nextStepName } from "@z8x/core/references";
import type { StepNode } from "./draft";
import { lineOf } from "./place-step";

/** How far a copy lies from its original. */
const DUPLICATE_OFFSET = 40;

/**
 * Copies every selected step. The copies are selected instead of the originals,
 * and each gets a name of its own. Returns the same list when nothing is copied.
 *
 * @param mayCopy false for a manual trigger, of which there can be only one.
 */
export function duplicateSelectedNodes(
  nodes: StepNode[],
  {
    makeId,
    usedNames,
    mayCopy = () => true,
  }: {
    makeId: (original: StepNode) => string;
    usedNames: Iterable<string>;
    mayCopy?: (node: StepNode) => boolean;
  },
): StepNode[] {
  const names = new Set(usedNames);
  const copies = nodes
    .filter((node) => node.selected && mayCopy(node))
    .map((original): StepNode => {
      const { data, position } = original;
      const name = nextStepName(data.type, names);
      names.add(name);
      return {
        id: makeId(original),
        type: "step",
        position: {
          x: position.x + DUPLICATE_OFFSET,
          y: position.y + DUPLICATE_OFFSET,
        },
        data: { ...data, name },
        selected: true,
      };
    });
  if (copies.length === 0) return nodes;
  return [
    ...nodes.map((node) =>
      node.selected ? { ...node, selected: false } : node,
    ),
    ...copies,
  ];
}

/**
 * The lines between steps that were copied together, for their copies.
 *
 * @param copyOf the id of each copy, by the id of its original.
 */
export const copiedLines = (
  edges: Edge[],
  copyOf: ReadonlyMap<string, string>,
): Edge[] =>
  edges.flatMap(({ source, sourceHandle = null, target }) => {
    const from = copyOf.get(source);
    const to = copyOf.get(target);
    return from && to ? [lineOf(from, sourceHandle, to)] : [];
  });

/** Returns the same list when every step is selected already. */
export function selectAllNodes(nodes: StepNode[]): StepNode[] {
  if (nodes.every(({ selected }) => selected)) return nodes;
  return nodes.map((node) =>
    node.selected ? node : { ...node, selected: true },
  );
}

/** While somebody types or a dialog is open, the keys are not for the canvas. */
export function shouldSuppressShortcut(
  activeTagName: string | undefined,
  isContentEditable: boolean,
  hasOpenDialog: boolean,
): boolean {
  if (hasOpenDialog || isContentEditable) return true;
  return ["INPUT", "TEXTAREA", "SELECT"].includes(
    activeTagName?.toUpperCase() ?? "",
  );
}
