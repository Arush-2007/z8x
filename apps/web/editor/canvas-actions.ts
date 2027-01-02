"use client";

import { useReactFlow, useStoreApi } from "@xyflow/react";
import { useMemo } from "react";
import { tellNotLoaded } from "../components/later";
import { toast } from "../components/toast";
import { useEditor } from "./editor-context";
import { NODE_SIZE } from "./lib/canvas-metrics";
import { fromDraft, type StepData, type StepNode } from "./lib/draft";
import type { Canvas } from "./lib/place-step";
import { type Way, waysOf } from "./lib/ways";

/** The code is downloaded when the pointer comes to the canvas. */
export const loadTidy = () => import("./tidy-steps");
export const loadBoxes = () => import("./boxes");
export const loadPasteSteps = () => import("./paste-steps");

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

/** How a workflow is framed when it is opened: never larger than it is. */
export const OPENING_VIEW = { ...FIT_VIEW, maxZoom: 1 } as const;

/** Whether a dialog covers the canvas, so that keys are not meant for it. */
export const hasOpenDialog = () =>
  document.querySelector(
    '[role="dialog"][data-state="open"], [role="alertdialog"][data-state="open"]',
  ) !== null;

/** The changes to the canvas that do not come from the pointer. */
export function useCanvasActions() {
  const editor = useEditor();
  const { session, nodeOf, newStepBranchesOf, boxView } = editor;
  const { setNodes, setEdges, fitView, getNode, getZoom, setCenter } =
    useReactFlow<StepNode>();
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
    /** Selects these steps and no line. */
    const selectOnly = (isChosen: (node: StepNode) => boolean) => {
      const { nodes, edges } = shown();
      const mark = <Item extends { selected?: boolean }>(
        item: Item,
        selected: boolean,
      ) => (Boolean(item.selected) === selected ? item : { ...item, selected });
      show({
        nodes: nodes.map((node) => mark(node, isChosen(node))),
        edges: edges.map((edge) => mark(edge, false)),
      });
    };
    let isNudging = false;
    /** Brings the whole workflow into view. */
    const fit = () => {
      const view = boxView.get();
      if (view) view.fit();
      else void fitView({ ...FIT_VIEW, duration: 300 });
    };

    const branchesOf = ({ id, data }: StepNode) =>
      session.check.get().branches[id] ?? newStepBranchesOf(data);
    const waysFrom = (node: StepNode): Way[] =>
      waysOf(
        branchesOf(node),
        shown().edges.flatMap(({ source, sourceHandle }) =>
          source === node.id ? [sourceHandle] : [],
        ),
        node.data,
      );
    /** The selected steps as a text, or "". The lines are sorted out later. */
    const copied = () => {
      const { nodes, edges } = shown();
      const chosen = nodes.filter((node) => node.selected);
      if (chosen.length === 0) return "";
      const branches = Object.fromEntries(
        chosen.map((node) => [node.id, branchesOf(node)]),
      );
      return JSON.stringify({ nodes: chosen, edges, branches });
    };
    const paste = async (
      text: string,
      pointer: { x: number; y: number } | null,
    ) => {
      const loaded = text && (await loadPasteSteps().catch(tellNotLoaded));
      if (loaded) loaded.pasteSteps(editor, actions, text, pointer);
    };

    const actions = {
      undo: () => step("undo"),
      redo: () => step("redo"),

      hasManualTrigger: () => shown().nodes.some(isManual),

      waysFrom,
      /** The canvas as it is now. */
      shown,
      show,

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

      /** Copies the selected steps, and keeps the lines between them. */
      duplicate: () => void paste(copied(), null),
      copied,
      paste,

      /**
       * Moves the selected steps. Until `settle`, they count as being dragged, so
       * that holding a key down is one change.
       */
      nudge(x: number, y: number) {
        isNudging = true;
        const { nodes, edges } = shown();
        show({
          nodes: nodes.map((node) => {
            const { x: left, y: top } = node.position;
            const position = { x: left + x, y: top + y };
            return node.selected ? { ...node, position, dragging: true } : node;
          }),
          edges,
        });
      },
      settle() {
        if (!isNudging) return;
        isNudging = false;
        setNodes(shown().nodes.map((node) => ({ ...node, dragging: false })));
      },

      selectOnly,
      fit,
      /** Puts the selected steps in a box. */
      group: () =>
        loadBoxes().then(
          ({ groupSteps }) => groupSteps(editor, actions),
          tellNotLoaded,
        ),

      /** Selects one step and brings it to the middle. */
      select(id: string) {
        const node = getNode(id);
        if (!node) return;
        boxView.get()?.open(id);
        selectOnly((other) => other.id === id);
        const { width = NODE_SIZE, height = NODE_SIZE } = node.measured ?? {};
        void setCenter(
          node.position.x + width / 2,
          node.position.y + height / 2,
          { zoom: Math.max(getZoom(), 0.75), duration: 300 },
        );
      },

      /** Puts every step in its tidy place, in the shape of the canvas. */
      tidy: (canvas: Element | null) =>
        loadTidy().then(
          ({ tidySteps }) => tidySteps(editor, actions, canvas),
          tellNotLoaded,
        ),
    };
    return actions;
  }, [editor, store]);
}

export type CanvasActions = ReturnType<typeof useCanvasActions>;
