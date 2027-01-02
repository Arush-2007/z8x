"use client";

import { useReactFlow, useStoreApi } from "@xyflow/react";
import { nextStepName } from "@z8x/core/references";
import { useMemo } from "react";
import { toast } from "../components/toast";
import { ONE_MANUAL_TRIGGER, useCanvasActions } from "./canvas-actions";
import { type Gap, useEditor } from "./editor-context";
import { NODE_SIZE, ROW_PITCH } from "./lib/canvas-metrics";
import type { StepData, StepNode } from "./lib/draft";
import {
  addAfter,
  type Canvas,
  freePlace,
  insertInLine,
} from "./lib/place-step";
import { shownName } from "./lib/shown-name";
import { shapeOf, wayOffset } from "./lib/ways";

/** What a person picked from a list of steps. */
export interface NewStep {
  type: string;
  /** Only what it does, for a node that does several things. */
  settings: StepData["settings"];
}

/**
 * Adds steps to the canvas. Only the lists of steps use it, so the browser downloads
 * it with them.
 */
export function useNewSteps() {
  const { session, newest, newStepBranchesOf } = useEditor();
  const { getNode, setCenter, screenToFlowPosition } = useReactFlow<StepNode>();
  const store = useStoreApi<StepNode>();
  const { shown, show, undo, waysFrom, hasManualTrigger } = useCanvasActions();

  // biome-ignore lint/correctness/useExhaustiveDependencies: React Flow's functions do the same in every render
  return useMemo(() => {
    /** Without a place. A node may have left the list since the page opened. */
    const make = ({ type, settings }: NewStep): StepNode | null => {
      const node = newest.get(type);
      if (!node) return null;
      if (node.start === "manual" && hasManualTrigger()) {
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
            if (session.draft === draft) undo();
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
    };
  }, [session, newest, newStepBranchesOf, store, shown, show, undo, waysFrom]);
}
