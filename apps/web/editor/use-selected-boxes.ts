import { useStoreApi } from "@xyflow/react";
import type { WorkflowBox } from "@z8x/core/contracts";
import { useEffect } from "react";
import { foldedRect, stepsIn } from "./lib/boxes";
import type { StepNode } from "./lib/draft";

/**
 * A selection rectangle also finds steps that nobody sees. In the end, a folded box
 * is selected as a whole if the rectangle has touched it, and otherwise not at all.
 */
export function useSelectedBoxes(boxes: WorkflowBox[]) {
  const store = useStoreApi<StepNode>();
  useEffect(() => {
    const folded = boxes.filter(({ isFolded }) => isFolded);
    if (folded.length === 0) return;
    let last = store.getState().userSelectionRect;
    return store.subscribe(({ userSelectionRect, userSelectionActive }) => {
      if (userSelectionActive && userSelectionRect) last = userSelectionRect;
      if (userSelectionActive || !last) return;
      const { x, y, width, height } = last;
      last = null;
      const { nodes, edges, transform, setNodes } = store.getState();
      const [left, top, zoom] = transform;
      const wanted = new Map<string, boolean>();
      for (const box of folded) {
        const steps = stepsIn(box, nodes);
        if (steps.length === 0) continue;
        const rect = foldedRect(box.name, steps, edges);
        const isTouched =
          rect.x * zoom + left < x + width &&
          (rect.x + rect.width) * zoom + left > x &&
          rect.y * zoom + top < y + height &&
          (rect.y + rect.height) * zoom + top > y;
        for (const { id } of steps) wanted.set(id, isTouched);
      }
      const isRight = (node: StepNode) =>
        (wanted.get(node.id) ?? Boolean(node.selected)) ===
        Boolean(node.selected);
      if (nodes.every(isRight)) return;
      // After React Flow has finished with it.
      queueMicrotask(() =>
        setNodes(
          store
            .getState()
            .nodes.map((node) =>
              isRight(node)
                ? node
                : { ...node, selected: wanted.get(node.id) ?? false },
            ),
        ),
      );
    });
  }, [boxes, store]);
}
