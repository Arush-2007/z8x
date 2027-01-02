import type { Edge, Node } from "@xyflow/react";
import type { WorkflowDraft, WorkflowStep } from "@z8x/core/contracts";
import { autoLayoutNodes } from "./auto-layout";
import { ROW_PITCH } from "./canvas-metrics";

/** What a step holds on the canvas. Its id and its place belong to React Flow. */
export type StepData = Omit<WorkflowStep, "id">;
export type StepNode = Node<StepData, "step">;

/** The parts of a draft that the canvas does not show. */
type Others = Pick<WorkflowDraft, "inputs" | "runName">;

/**
 * The canvas as a draft. The order of steps and lines stays, because another
 * order would count as a change that is not published.
 */
export function toDraft(
  nodes: StepNode[],
  edges: Edge[],
  { inputs, runName }: Others,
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
    layout: Object.fromEntries(
      nodes.map(({ id, position: { x, y } }) => [id, { x, y }]),
    ),
  };
}

/**
 * A draft as steps and lines for the canvas. What is already there and did not
 * change stays the same object, so undoing redraws only what it brings back.
 */
export function fromDraft(
  draft: WorkflowDraft,
  shown: { nodes: StepNode[]; edges: Edge[] } = { nodes: [], edges: [] },
): { nodes: StepNode[]; edges: Edge[] } {
  const places = placesOf(draft);
  const shownNodes = new Map(shown.nodes.map((node) => [node.id, node]));
  const nodes = draft.steps.map(({ id, ...data }): StepNode => {
    const position = places.get(id) ?? { x: 0, y: 0 };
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
      shownEdges.get(id) ?? {
        id,
        source: line.from,
        target: line.to,
        sourceHandle: line.branch,
      },
    );
  }
  return { nodes, edges: [...edges.values()] };
}

/** Everything but the places, which do not count as a change to publish. */
export const isSameWork = (a: WorkflowDraft, b: WorkflowDraft): boolean =>
  JSON.stringify({ ...a, layout: null }) ===
  JSON.stringify({ ...b, layout: null });

const keyOf = ({ from, to, branch }: WorkflowDraft["lines"][number]) =>
  JSON.stringify([from, to, branch]);

const isSameStep = (a: StepData, b: StepData) =>
  a.name === b.name &&
  a.type === b.type &&
  a.version === b.version &&
  a.connectionId === b.connectionId &&
  a.settings === b.settings;

/** Steps that nobody has placed get a tidy place below the others. */
function placesOf({ steps, lines, layout = {} }: WorkflowDraft) {
  const placed = new Map(
    steps.flatMap(({ id }) => {
      const place = Object.hasOwn(layout, id) ? layout[id] : undefined;
      return place ? [[id, place] as const] : [];
    }),
  );
  const missing = steps.filter(({ id }) => !placed.has(id));
  if (missing.length === 0) return placed;

  const others = [...placed.values()];
  const left = others.length > 0 ? Math.min(...others.map(({ x }) => x)) : 0;
  const top =
    others.length > 0
      ? Math.max(...others.map(({ y }) => y)) + ROW_PITCH * 2
      : 0;
  const tidy = autoLayoutNodes(
    missing.map(({ id }) => ({ id, position: { x: 0, y: 0 } })),
    lines.map(({ from, to }) => ({ source: from, target: to })),
  );
  for (const { id, position } of tidy) {
    placed.set(id, { x: position.x + left, y: position.y + top });
  }
  return placed;
}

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
