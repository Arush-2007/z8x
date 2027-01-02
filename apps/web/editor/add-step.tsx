"use client";

import { XIcon } from "lucide-react";
import type { RefObject } from "react";
import { ONE_MANUAL_TRIGGER, useCanvasActions } from "./canvas-actions";
import { useDroppedStep } from "./dropped-step";
import { StepList } from "./step-list";
import { useEscape } from "./use-escape";
import { useNewSteps } from "./use-new-steps";

/** Every step there is, over the canvas. One can also be dragged out of it. */
export function AddStep({
  canvas,
  onClose,
}: {
  canvas: RefObject<HTMLDivElement | null>;
  onClose: () => void;
}) {
  const { hasManualTrigger } = useCanvasActions();
  const { addAlone } = useNewSteps();
  useDroppedStep(canvas);
  useEscape(onClose);

  return (
    <section
      role="dialog"
      data-state="open"
      aria-label="Add step"
      className="floating-bar add-step nopan nodrag nowheel"
    >
      <header>
        <h2>Add step</h2>
        <button
          type="button"
          className="bar-button"
          aria-label="Close"
          onClick={onClose}
        >
          <XIcon />
        </button>
      </header>
      <StepList
        withStarts
        whyNot={(node) =>
          node.start === "manual" && hasManualTrigger()
            ? ONE_MANUAL_TRIGGER
            : null
        }
        onPick={(step) => {
          onClose();
          addAlone(step, canvas.current);
        }}
        onDragEnd={(event) => {
          if (event.dataTransfer.dropEffect !== "none") onClose();
        }}
      >
        <footer>
          <p>
            Click to add a step in the middle, or drag it onto the canvas. To
            connect it, drag from the “+” of a step to it.
          </p>
        </footer>
      </StepList>
    </section>
  );
}
