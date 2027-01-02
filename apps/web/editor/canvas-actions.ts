"use client";

import { useReactFlow, useStoreApi } from "@xyflow/react";
import { nextStepName } from "@z8x/core/references";
import { useMemo } from "react";
import { toast } from "../components/toast";
import { type Gap, useEditor } from "./editor-context";
import { autoLayoutNodes, layoutChanged, type Room } from "./lib/auto-layout";
import { NODE_SIZE, ROW_PITCH } from "./lib/canvas-metrics";
import { fromDraft, type StepData, type StepNode } from "./lib/draft";
import { kindOf } from "./lib/kind";
import {
  copiedLines,
  duplicateSelectedNodes,
  selectAllNodes,
} from "./lib/node-shortcuts";
import {
  addAfter,
  type Canvas,
  freePlace,
  insertInLine,
} from "./lib/place-step";
import { roomOf } from "./lib/route";
import type { Branch } from "./lib/shown-check";
import { shownName } from "./lib/shown-name";
import { shapeOf, type Way, wayOffset, waysOf } from "./lib/ways";

export const ONE_MANUAL_TRIGGER =
  "Only one manual trigger is allowed per workflow";

/**
 * How the workflow is framed when the person asks for it. Names and what lies over
 * the canvas need more space on some sides. Without the upper limit, a single step
 * would fill the whole canvas.
 */
export const FIT_VIEW = {
  maxZoom: 1.4,
  padding: { top: "70px", bottom: "150px", left: "8%", right: "8%" },
} as const;

/** What a person picked from a list of steps. */
export interface NewStep {
  type: string;
  /** Only what it does, for a node that does several things. */
  settings: StepData["settings"];
}

/** Whether a dialog covers the canvas, so that keys are not meant for it. */
export const hasOpenDialog = () =>
  document.querySelector(
    '[role="dialog"][data-state="open"], [role="alertdialog"][data-state="open"]',
  ) !== null;

/** The changes to the canvas that do not come from the pointer. */
export function useCanvasActions() {
  const { session, nodeOf, newest, newStepBranchesOf } = useEditor();
  const {
    setNodes,
    setEdges,
    fitView,
    getNode,
    getZoom,
    setCenter,
    screenToFlowPosition,
  } = useReactFlow<StepNode>();
  const store = useStoreApi<StepNode>();

  // biome-ignore lint/correctness/useExhaustiveDependencies: React Flow's functions do the same in every render
  return useMemo(() => {
    const shown = () => ({
      nodes: store.getState().nodes,
      edges: store.getState().edges,
    });
    const isManual = ({ data }: { data: StepData }) =>
      nodeOf(data)?.start === "manual";

    const step = (direction: "undo" | "redo") => {
      const draft = session[direction]();
      if (!draft) return;
      toast.dismiss("step-added");
      const { nodes, edges } = fromDraft(draft, shown());
      setNodes(nodes);
      setEdges(edges);
    };

    /** Both at once, so that undoing takes back both. */
    const show = ({ nodes, edges }: Canvas) => {
      const { setNodes, setEdges } = store.getState();
      setEdges(edges);
      setNodes(nodes);
    };
    const waysFrom = ({ id, data }: StepNode): Way[] =>
      waysOf(
        session.check.get().branches[id] ?? newStepBranchesOf(data),
        shown().edges.flatMap(({ source, sourceHandle }) =>
          source === id ? [sourceHandle] : [],
        ),
      );
    /** Without a place. A node may have left the list since the page opened. */
    const make = ({ type, settings }: NewStep): StepNode | null => {
      const node = newest.get(type);
      if (!node) return null;
      if (node.start === "manual" && shown().nodes.some(isManual)) {
        toast.error(ONE_MANUAL_TRIGGER, { id: "manual-trigger" });
        return null;
      }
      return {
        id: crypto.randomUUID(),
        type: "step",
        position: { x: 0, y: 0 },
        selected: true,
        data: {
          name: nextStepName(type, session.usedNames),
          type,
          version: node.version,
          connectionId: null,
          settings,
        },
      };
    };
    /** Shows a new step, and offers to take it back, because others may move. */
    const added = (
      canvas: Canvas,
      { id, data }: StepNode,
      { isDropped = false } = {},
    ) => {
      show({
        ...canvas,
        nodes: canvas.nodes.map((node) =>
          node.selected && node.id !== id ? { ...node, selected: false } : node,
        ),
      });
      const node = canvas.nodes.find((node) => node.id === id);
      // Somebody who drops a step sees it.
      if (node && !isDropped) bringIntoView(node);
      session.readCanvas();
      const { draft } = session;
      toast.success(`${shownName(data.name)} added`, {
        id: "step-added",
        action: {
          label: "Undo",
          onClick: () => {
            if (session.draft === draft) step("undo");
            else
              toast.info("You have changed more since then. Use Undo below.");
          },
        },
      });
    };
    /** Moves the canvas only if the step would be outside, or below the bar. */
    const bringIntoView = ({ position }: StepNode) => {
      const { transform, width, height } = store.getState();
      const [left, top, zoom] = transform;
      const x = position.x * zoom + left;
      const y = position.y * zoom + top;
      const size = NODE_SIZE * zoom;
      const isSeen =
        x > 20 && y > 20 && x + size < width - 60 && y + size < height - 130;
      if (isSeen) return;
      void setCenter(position.x + NODE_SIZE / 2, position.y + NODE_SIZE / 2, {
        zoom,
        duration: 300,
      });
    };

    return {
      undo: () => step("undo"),
      redo: () => step("redo"),

      hasManualTrigger: () => shown().nodes.some(isManual),

      waysFrom,

      /** The line that a step added after this one goes into, if there is one. */
      lineAfter(id: string, branch: string | null): string | null {
        const lines = shown().edges.filter(
          ({ source, sourceHandle }) =>
            source === id && (sourceHandle ?? null) === branch,
        );
        // With more, nobody knows which of them is meant.
        return lines.length === 1 ? (lines[0]?.id ?? null) : null;
      },

      /** Into a line, or behind a way out that leads nowhere yet. */
      addAt(gap: Gap, picked: NewStep) {
        const node = make(picked);
        if (!node) return;
        if ("lineId" in gap) {
          const wayOn = newStepBranchesOf(node.data)[0]?.id ?? null;
          added(insertInLine(shown(), gap.lineId, node, wayOn), node);
          return;
        }
        const { id, branch } = gap.from;
        const source = getNode(id);
        if (!source) return;
        const ways = waysFrom(source);
        const index = Math.max(
          0,
          ways.findIndex((way) => way.id === branch),
        );
        // In a fork, the other way may go straight on.
        const offset =
          shapeOf(ways) === "fork"
            ? index * ROW_PITCH
            : wayOffset(ways.length, index);
        added(addAfter(shown(), { id, branch, offset }, node), node);
      },

      /**
       * With no line to it. Where it was dropped, or else in the middle of what is
       * seen.
       */
      addAlone(
        picked: NewStep,
        place: { clientX: number; clientY: number } | Element | null,
      ) {
        const node = make(picked);
        if (!node || !place) return;
        const isDropped = !(place instanceof Element);
        const area = isDropped ? null : place.getBoundingClientRect();
        const middle = screenToFlowPosition(
          area
            ? { x: area.x + area.width / 2, y: area.y + area.height / 2 }
            : isDropped
              ? { x: place.clientX, y: place.clientY }
              : { x: 0, y: 0 },
        );
        const wanted = {
          x: Math.round(middle.x - NODE_SIZE / 2),
          y: Math.round(middle.y - NODE_SIZE / 2),
        };
        const { nodes, edges } = shown();
        // Somebody who drops a step has chosen the place.
        const position = isDropped ? wanted : freePlace(nodes, wanted);
        const placed = { ...node, position };
        added({ nodes: [...nodes, placed], edges }, placed, { isDropped });
      },

      /** Changes a step's settings and saves at once. */
      change(id: string, change: Partial<StepData>) {
        session.saveNextAtOnce();
        setNodes(
          shown().nodes.map((node) =>
            node.id === id
              ? { ...node, data: { ...node.data, ...change } }
              : node,
          ),
        );
      },

      /** The copies keep the lines between them. */
      duplicate() {
        const { nodes, edges } = shown();
        const copyOf = new Map<string, string>();
        const branches: Record<string, Branch[]> = {};
        const next = duplicateSelectedNodes(nodes, {
          makeId(original) {
            const id = crypto.randomUUID();
            copyOf.set(original.id, id);
            branches[id] =
              session.check.get().branches[original.id] ??
              newStepBranchesOf(original.data);
            return id;
          },
          usedNames: session.usedNames,
          mayCopy: (node) => !isManual(node),
        });
        if (nodes.some((node) => node.selected && isManual(node))) {
          toast.error(ONE_MANUAL_TRIGGER, { id: "manual-trigger" });
        }
        if (next === nodes) return;
        session.setBranches(branches);
        show({ nodes: next, edges: [...edges, ...copiedLines(edges, copyOf)] });
      },

      selectAll: () => setNodes(selectAllNodes(shown().nodes)),

      /** Selects one step and brings it to the middle. */
      select(id: string) {
        const node = getNode(id);
        if (!node) return;
        setNodes(
          shown().nodes.map((other) =>
            Boolean(other.selected) === (other.id === id)
              ? other
              : { ...other, selected: other.id === id },
          ),
        );
        const { width = NODE_SIZE, height = NODE_SIZE } = node.measured ?? {};
        void setCenter(
          node.position.x + width / 2,
          node.position.y + height / 2,
          { zoom: Math.max(getZoom(), 0.75), duration: 300 },
        );
      },

      /** Puts every step in its tidy place, in the shape of the canvas. */
      tidy(canvas: Element | null) {
        const { nodes, edges } = shown();
        const { width = 0, height = 0 } = canvas?.getBoundingClientRect() ?? {};
        const rooms = new Map<string, Room>();
        const offsets = new Map(
          nodes.map((node) => {
            const ways = waysFrom(node);
            const { name, type, settings } = node.data;
            const known = nodeOf(node.data);
            const kind = known ? kindOf(known, settings) : type;
            rooms.set(node.id, roomOf(name, kind, ways));
            const isList = shapeOf(ways) === "list";
            return [
              node.id,
              // A fork is almost level.
              isList
                ? new Map(
                    ways.map(({ id }, at) => [id, wayOffset(ways.length, at)]),
                  )
                : null,
            ] as const;
          }),
        );
        const joins = edges.map(({ source, target, sourceHandle = null }) => ({
          source,
          target,
          offset: offsets.get(source)?.get(sourceHandle) ?? 0,
        }));
        const next = autoLayoutNodes(nodes, joins, {
          aspectRatio: height > 0 ? width / height : undefined,
          rooms,
        });
        if (!layoutChanged(nodes, next)) {
          toast.info("Layout is already tidy");
          return;
        }
        setNodes(next);
        void fitView({ ...FIT_VIEW, duration: 300 });
      },
    };
  }, [session, nodeOf, newest, newStepBranchesOf, store]);
}
