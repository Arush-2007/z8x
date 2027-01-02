import type { Edge, Node } from "@xyflow/react";
import type { WorkflowDraft, WorkflowStep } from "@z8x/core/contracts";
import type { Rows } from "./ways";

/** What a step holds on the canvas. Its id and its place belong to React Flow. */
export type StepData = Omit<WorkflowStep, "id"> & {
  /** Of a list that “Tidy workflow” has stretched. It is saved with the place. */
  rows?: Rows;
  /** Of a list that is drawn small. This is saved with the place too. */
  isFolded?: boolean;
};
export type StepNode = Node<StepData, "step">;

/** The parts of a draft that the canvas does not show. */
type Others = Pick<WorkflowDraft, "inputs" | "runName" | "boxes">;

/**
 * The canvas as a draft. The order of steps and lines stays, because another
 * order would count as a change that is not published.
 */
export function toDraft(
  nodes: StepNode[],
  edges: Edge[],
  { inputs, runName, boxes }: Others,
): WorkflowDraft {
  const lines = new Map<string, WorkflowDraft["lines"][number]>();
  for (const edge of edges) {
    const { source: from, target: to } = edge;
    const line = { from, to, branch: edge.sourceHandle ?? null };
    // Setting a key again keeps its place.
    lines.set(keyOf(line), line);
  }
  return {
    inputs,
    steps: nodes.map(({ id, data }) => ({
      id,
      name: data.name,
      type: data.type,
      version: data.version,
      connectionId: data.connectionId,
      settings: data.settings,
    })),
    lines: [...lines.values()],
    runName,
    boxes: withoutGone(boxes, nodes),
    layout: Object.fromEntries(
      nodes.map(({ id, position: { x, y }, data: { rows, isFolded } }) => [
        id,
        { x, y, ...(rows && { rows }), ...(isFolded && { isFolded }) },
      ]),
    ),
  };
}

/** A box goes with its last step. Undoing brings back both. */
function withoutGone(
  boxes: WorkflowDraft["boxes"],
  nodes: StepNode[],
): WorkflowDraft["boxes"] {
  if (!boxes) return undefined;
  const ids = new Set(nodes.map(({ id }) => id));
  const left = boxes.flatMap((box) => {
    const steps = box.steps.filter((id) => ids.has(id));
    if (steps.length === box.steps.length) return [box];
    return steps.length > 0 ? [{ ...box, steps }] : [];
  });
  return left.length > 0 ? left : undefined;
}

/** `withPlaces` has given every step a place before. */
const NOWHERE = { x: 0, y: 0 };
type Place = NonNullable<WorkflowDraft["layout"]>[string];

/**
 * A draft as steps and lines for the canvas. What is already there and did not
 * change stays the same object, so undoing redraws only what it brings back.
 */
export function fromDraft(
  draft: WorkflowDraft,
  shown: { nodes: StepNode[]; edges: Edge[] } = { nodes: [], edges: [] },
): { nodes: StepNode[]; edges: Edge[] } {
  const { layout = {} } = draft;
  const shownNodes = new Map(shown.nodes.map((node) => [node.id, node]));
  const nodes = draft.steps.map(({ id, ...step }): StepNode => {
    const { rows, isFolded, ...position }: Place =
      (Object.hasOwn(layout, id) && layout[id]) || NOWHERE;
    const data: StepData = {
      ...step,
      ...(rows && { rows }),
      ...(isFolded && { isFolded }),
    };
    const node = shownNodes.get(id);
    if (!node) return { id, type: "step", position, data };
    const isPlaced =
      node.position.x === position.x && node.position.y === position.y;
    if (isPlaced && isSameStep(node.data, data)) return node;
    return { ...node, position, data };
  });

  const shownEdges = new Map(
    shown.edges.map((edge) => [
      keyOf({
        from: edge.source,
        to: edge.target,
        branch: edge.sourceHandle ?? null,
      }),
      edge,
    ]),
  );
  const edges = new Map<string, Edge>();
  for (const line of draft.lines) {
    const id = keyOf(line);
    edges.set(
      id,
      shownEdges.get(id) ?? lineOf(line.from, line.branch, line.to),
    );
  }
  return { nodes, edges: [...edges.values()] };
}

/** Everything but the places and boxes, which do not count as a change to publish. */
export const isSameWork = (a: WorkflowDraft, b: WorkflowDraft): boolean =>
  JSON.stringify(workOf(a)) === JSON.stringify(workOf(b));

const workOf = ({ layout: _, boxes: __, ...work }: WorkflowDraft) => work;

/** A line as the canvas has it. */
export const lineOf = (
  source: string,
  sourceHandle: string | null,
  target: string,
): Edge => ({
  id: keyOf({ from: source, to: target, branch: sourceHandle }),
  source,
  target,
  sourceHandle,
});

const keyOf = ({ from, to, branch }: WorkflowDraft["lines"][number]) =>
  JSON.stringify([from, to, branch]);

const isSameStep = (a: StepData, b: StepData) =>
  a.name === b.name &&
  a.type === b.type &&
  a.version === b.version &&
  a.connectionId === b.connectionId &&
  a.settings === b.settings &&
  a.isFolded === b.isFolded &&
  JSON.stringify(a.rows) === JSON.stringify(b.rows);

/**
 * Whether two states of React Flow show the same draft. It compares objects and
 * no texts, because it is asked after every click.
 */
export const isSameCanvas = (
  a: { nodes: StepNode[]; edges: Edge[] },
  b: { nodes: StepNode[]; edges: Edge[] },
): boolean =>
  (a.nodes === b.nodes ||
    (a.nodes.length === b.nodes.length &&
      a.nodes.every((node, index) => {
        const other = b.nodes[index];
        return (
          node.id === other?.id &&
          node.data === other.data &&
          node.position.x === other.position.x &&
          node.position.y === other.position.y
        );
      }))) &&
  (a.edges === b.edges ||
    (a.edges.length === b.edges.length &&
      a.edges.every((edge, index) => {
        const other = b.edges[index];
        return (
          edge.source === other?.source &&
          edge.target === other.target &&
          edge.sourceHandle === other.sourceHandle
        );
      })));
