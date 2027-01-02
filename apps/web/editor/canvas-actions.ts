"use client";

import { useReactFlow, useStoreApi } from "@xyflow/react";
import { useMemo } from "react";
import { tellNotLoaded } from "../components/later";
import { toast } from "../components/toast";
import { useEditor } from "./editor-context";
import { NODE_SIZE } from "./lib/canvas-metrics";
import { fromDraft, type StepData, type StepNode } from "./lib/draft";
import { kindOf } from "./lib/kind";
import { selectAllNodes } from "./lib/node-shortcuts";
import type { Canvas } from "./lib/place-step";
import type { Branch } from "./lib/shown-check";
import { type Way, waysOf } from "./lib/ways";

/** The code is downloaded when the pointer comes to the canvas. */
export const loadTidy = () => import("./lib/tidy");
export const loadCopySteps = () => import("./lib/copy-steps");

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

/** Whether a dialog covers the canvas, so that keys are not meant for it. */
export const hasOpenDialog = () =>
  document.querySelector(
    '[role="dialog"][data-state="open"], [role="alertdialog"][data-state="open"]',
  ) !== null;

/** The changes to the canvas that do not come from the pointer. */
export function useCanvasActions() {
  const { session, nodeOf, newest, newStepBranchesOf } = useEditor();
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
    const waysFrom = ({ id, data }: StepNode): Way[] =>
      waysOf(
        session.check.get().branches[id] ?? newStepBranchesOf(data),
        shown().edges.flatMap(({ source, sourceHandle }) =>
          source === id ? [sourceHandle] : [],
        ),
        data.rows,
      );
    return {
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

      /** The copies keep the lines between them. */
      async duplicate() {
        const loaded = await loadCopySteps().catch(tellNotLoaded);
        if (!loaded) return;
        const { copiedLines, duplicateSelectedNodes } = loaded;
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
      async tidy(canvas: Element | null) {
        const { tidyNodes } = await loadTidy();
        const { width = 0, height = 0 } = canvas?.getBoundingClientRect() ?? {};
        const next = tidyNodes(shown(), {
          waysFrom,
          kindOf: ({ data }) => {
            const node = nodeOf(data);
            return node ? kindOf(node, data.settings) : data.type;
          },
          canvas: { width, height },
        });
        if (!next) {
          toast.info("Layout is already tidy");
          return;
        }
        setNodes(next);
        void fitView({ ...FIT_VIEW, duration: 300 });
      },
    };
  }, [session, nodeOf, newest, newStepBranchesOf, store]);
}
