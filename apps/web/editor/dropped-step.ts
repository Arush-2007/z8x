import { useReactFlow } from "@xyflow/react";
import { type RefObject, useEffect } from "react";
import { useEditor } from "./editor-context";
import { type NewStep, useNewSteps } from "./use-new-steps";

/** What a step from the list carries while it is dragged. */
export const PICKED_STEP = "application/x-picked-step";

/** Adds a step where it is dropped: into a line, or anywhere on its own. */
export function useDroppedStep(canvas: RefObject<HTMLDivElement | null>) {
  const { newest } = useEditor();
  const { addAt, addAlone } = useNewSteps();
  const { getEdge } = useReactFlow();
  useEffect(() => {
    const drop = (event: DragEvent) => {
      const text = event.dataTransfer?.getData(PICKED_STEP);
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
    const allow = (event: DragEvent) => {
      event.preventDefault();
      if (event.dataTransfer) event.dataTransfer.dropEffect = "move";
    };
    const area = canvas.current;
    area?.addEventListener("drop", drop);
    area?.addEventListener("dragover", allow);
    return () => {
      area?.removeEventListener("drop", drop);
      area?.removeEventListener("dragover", allow);
    };
  }, [canvas, newest, addAt, addAlone, getEdge]);
}
