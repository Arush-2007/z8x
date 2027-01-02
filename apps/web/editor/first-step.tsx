"use client";

import { ChevronRightIcon, ZapIcon } from "lucide-react";
import type { RefObject } from "react";
import { useCanvasActions } from "./canvas-actions";
import { useEditor } from "./editor-context";
import { inListOrder } from "./lib/kind";
import { StepIcon } from "./step-icon";

/** In a workflow without steps. It is no step itself, so it is never saved. */
export function FirstStep({
  canvas,
}: {
  canvas: RefObject<HTMLDivElement | null>;
}) {
  const { newest } = useEditor();
  const { addAlone } = useCanvasActions();
  const starts = inListOrder(newest.values()).filter(({ start }) => start);
  return (
    <div className="first-step-place">
      <section aria-labelledby="first-step" className="floating-bar first-step">
        <span className="first-step-bolt">
          <ZapIcon />
        </span>
        <h2 id="first-step">What starts this workflow?</h2>
        {starts.map((node) => (
          <button
            key={node.type}
            type="button"
            className="step-list-row"
            data-colour={node.iconColour}
            title={node.description}
            onClick={() =>
              addAlone({ type: node.type, settings: {} }, canvas.current)
            }
          >
            <StepIcon node={node} className="step-icon" />
            <span>{node.name}</span>
            <ChevronRightIcon />
          </button>
        ))}
      </section>
    </div>
  );
}
