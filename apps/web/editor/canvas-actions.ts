"use client";

import { useReactFlow, useStoreApi } from "@xyflow/react";
import type { WorkflowDraft } from "@z8x/core/contracts";
import { useMemo } from "react";
import { toast } from "../components/toast";
import { useEditor } from "./editor-context";
import { autoLayoutNodes, layoutChanged } from "./lib/auto-layout";
import { MAX_ZOOM, NODE_SIZE } from "./lib/canvas-metrics";
import { fromDraft, type StepData, type StepNode, toDraft } from "./lib/draft";
import { duplicateSelectedNodes, selectAllNodes } from "./lib/node-shortcuts";
import type { Branch } from "./lib/shown-check";

export const ONE_MANUAL_TRIGGER =
  "Only one manual trigger is allowed per workflow";

/**
 * How the workflow is framed when the person asks for it: 15% of the canvas stays
 * free on each side. A number instead of a text would mean pixels.
 */
export const FIT_VIEW = { maxZoom: MAX_ZOOM, padding: "15%" } as const;

/** Whether a dialog covers the canvas, so that keys are not meant for it. */
export const hasOpenDialog = () =>
  document.querySelector(
    '[role="dialog"][data-state="open"], [role="alertdialog"][data-state="open"]',
  ) !== null;

/** The changes to the canvas that do not come from the pointer. */
export function useCanvasActions() {
  const { session, nodeOf, newStepBranchesOf } = useEditor();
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
      const { nodes, edges } = fromDraft(draft, shown());
      setNodes(nodes);
      setEdges(edges);
    };

    return {
      undo: () => step("undo"),
      redo: () => step("redo"),

      hasManualTrigger: () => shown().nodes.some(isManual),

      add: (node: StepNode) => setNodes([...shown().nodes, node]),

      /** Changes a step's settings and saves at once. */
      change(
        id: string,
        change: Partial<StepData>,
        follow?: (draft: WorkflowDraft) => WorkflowDraft | null,
      ) {
        session.saveNextAtOnce();
        const { nodes, edges } = shown();
        const changed = nodes.map((node) =>
          node.id === id
            ? { ...node, data: { ...node.data, ...change } }
            : node,
        );
        const next = follow?.(toDraft(changed, edges, session.draft));
        if (!next) return setNodes(changed);
        // One change, so undoing takes back all of it.
        session.commit(next);
        setNodes(fromDraft(next, { nodes: changed, edges }).nodes);
      },

      duplicate() {
        const { nodes } = shown();
        const branches: Record<string, Branch[]> = {};
        const next = duplicateSelectedNodes(nodes, {
          makeId(original) {
            const id = crypto.randomUUID();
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
        setNodes(next);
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
        void setCenter(
          node.position.x + NODE_SIZE / 2,
          node.position.y + NODE_SIZE / 2,
          { zoom: Math.max(getZoom(), 0.75), duration: 300 },
        );
      },

      /** Puts every step in its tidy place, in the shape of the canvas. */
      tidy(canvas: Element | null) {
        const { nodes, edges } = shown();
        const { width = 0, height = 0 } = canvas?.getBoundingClientRect() ?? {};
        const next = autoLayoutNodes(nodes, edges, {
          aspectRatio: height > 0 ? width / height : undefined,
        });
        if (!layoutChanged(nodes, next)) {
          toast.info("Layout is already tidy");
          return;
        }
        setNodes(next);
        void fitView({ ...FIT_VIEW, duration: 300 });
      },
    };
  }, [session, nodeOf, newStepBranchesOf, store]);
}
