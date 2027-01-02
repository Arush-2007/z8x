"use client";

import { useStore } from "@xyflow/react";
import { XIcon } from "lucide-react";
import { type RefObject, useState } from "react";
import { ONE_MANUAL_TRIGGER, useCanvasActions } from "./canvas-actions";
import { useDroppedStep } from "./dropped-step";
import { useEditor } from "./editor-context";
import type { StepNode } from "./lib/draft";
import { shownName } from "./lib/shown-name";
import { StepList } from "./step-list";
import { useEscape } from "./use-escape";
import { type NewStep, useNewSteps } from "./use-new-steps";

/** Every step there is, over the canvas. One can also be dragged out of it. */
export function AddStep({
  canvas,
  onClose,
}: {
  canvas: RefObject<HTMLDivElement | null>;
  onClose: () => void;
}) {
  const { nodeOf, newest } = useEditor();
  const { hasManualTrigger, waysFrom } = useCanvasActions();
  const { addAt, addAlone, lineAfter } = useNewSteps();
  useDroppedStep(canvas);
  const after = useStore(({ nodes }) => {
    const selected = nodes.filter((node) => node.selected);
    return selected.length === 1 ? (selected[0] as StepNode) : null;
  }, isSameStep);
  const ways = after ? waysFrom(after) : [];
  const [wanted, setWanted] = useState<string | null>(null);
  const way =
    ways.find(({ id }) => id === wanted) ??
    // The first that leads nowhere yet.
    ways.find(({ id }) => after && lineAfter(after.id, id) === null) ??
    ways[0];
  useEscape(onClose);

  const pick = (step: NewStep) => {
    onClose();
    if (!after || !way || newest.get(step.type)?.start) {
      addAlone(step, canvas.current);
      return;
    }
    const lineId = lineAfter(after.id, way.id);
    addAt(
      lineId === null ? { from: { id: after.id, branch: way.id } } : { lineId },
      step,
    );
  };
  const name = after && shownName(after.data.name);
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
        onPick={pick}
        onDragEnd={(event) => {
          if (event.dataTransfer.dropEffect !== "none") onClose();
        }}
      >
        <footer>
          {after && ways.length > 1 && (
            <fieldset>
              <legend>After {name}, on the way</legend>
              {ways.map(({ id, name }) => (
                <label key={id}>
                  <input
                    type="radio"
                    name="way"
                    checked={id === way?.id}
                    onChange={() => setWanted(id)}
                  />
                  {name}
                </label>
              ))}
            </fieldset>
          )}
          <p>
            {after
              ? `Click to add after ${name}, or drag a step onto the canvas.`
              : "Click to add a step in the middle, or drag it onto the canvas."}
            {after &&
              nodeOf(after.data) &&
              " What starts a workflow stands alone, because nothing can lead to it."}
          </p>
        </footer>
      </StepList>
    </section>
  );
}

/** Its place changes while it is dragged, and nothing here needs that. */
const isSameStep = (a: StepNode | null, b: StepNode | null) =>
  a?.id === b?.id && a?.data === b?.data;
