import type { StepNode } from "./draft";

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
