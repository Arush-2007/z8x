import { useReactFlow } from "@xyflow/react";
import type { DragEvent } from "react";
import { type NewStep, useCanvasActions } from "./canvas-actions";
import { useEditor } from "./editor-context";

/** What a step from the list carries while it is dragged. */
export const PICKED_STEP = "application/x-picked-step";

/** Adds a step where it is dropped: into a line, or anywhere on its own. */
export function useDroppedStep() {
  const { newest } = useEditor();
  const { addAt, addAlone } = useCanvasActions();
  const { getEdge } = useReactFlow();
  return (event: DragEvent) => {
    const text = event.dataTransfer.getData(PICKED_STEP);
    if (!text) return;
    event.preventDefault();
    const step = JSON.parse(text) as NewStep;
    const { clientX, clientY } = event;
    const lineId = document
      .elementFromPoint(clientX, clientY)
      ?.closest<SVGElement>(".react-flow__edge")?.dataset.id;
    // Nothing can lead to what starts a workflow.
    const fits = newest.get(step.type)?.start === null;
    if (fits && lineId !== undefined && getEdge(lineId)) {
      addAt({ lineId }, step);
    } else addAlone(step, { clientX, clientY });
  };
}
