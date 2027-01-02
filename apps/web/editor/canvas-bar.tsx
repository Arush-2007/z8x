"use client";

import { useReactFlow, useStore } from "@xyflow/react";
import {
  HandIcon,
  MaximizeIcon,
  MinusIcon,
  MousePointer2Icon,
  PlusIcon,
  Redo2Icon,
  SparklesIcon,
  Undo2Icon,
} from "lucide-react";
import type { ComponentProps, RefObject } from "react";
import { tellNotLoaded } from "../components/later";
import { FIT_VIEW, useCanvasActions } from "./canvas-actions";
import { useEditor } from "./editor-context";
import { useValue } from "./lib/value";

/** The tools over the lower edge of the canvas. */
export function CanvasBar({
  canvas,
}: {
  canvas: RefObject<HTMLDivElement | null>;
}) {
  const { session, tool, isPickerOpen, preloadPicker } = useEditor();
  const { undo, redo, tidy } = useCanvasActions();
  const { zoomIn, zoomOut, zoomTo, fitView } = useReactFlow();
  const chosen = useValue(tool);
  const isOpen = useValue(isPickerOpen);
  const canUndo = useValue(session.history, ({ past }) => past.length > 0);
  const canRedo = useValue(session.history, ({ future }) => future.length > 0);
  return (
    <div role="toolbar" aria-label="Canvas" className="floating-bar canvas-bar">
      <BarButton
        name="Select steps"
        aria-pressed={chosen === "select"}
        onClick={() => tool.set("select")}
      >
        <MousePointer2Icon />
      </BarButton>
      <BarButton
        name="Move the canvas"
        aria-pressed={chosen === "move"}
        onClick={() => tool.set("move")}
      >
        <HandIcon />
      </BarButton>
      <BarButton name="Undo" disabled={!canUndo} onClick={undo}>
        <Undo2Icon />
      </BarButton>
      <BarButton name="Redo" disabled={!canRedo} onClick={redo}>
        <Redo2Icon />
      </BarButton>
      <span className="bar-rule not-small" />
      <BarButton
        name="Zoom out"
        className="bar-button is-narrow not-small"
        onClick={() => void zoomOut({ duration: 200 })}
      >
        <MinusIcon />
      </BarButton>
      <button
        type="button"
        className="bar-zoom not-small"
        title="Zoom to 100%"
        onClick={() => void zoomTo(1, { duration: 200 })}
      >
        <Zoom />
      </button>
      <BarButton
        name="Zoom in"
        className="bar-button is-narrow not-small"
        onClick={() => void zoomIn({ duration: 200 })}
      >
        <PlusIcon />
      </BarButton>
      <BarButton
        name="Show the whole workflow"
        onClick={() => void fitView({ ...FIT_VIEW, duration: 300 })}
      >
        <MaximizeIcon />
      </BarButton>
      <span className="bar-rule not-small" />
      <BarButton
        name="Tidy workflow"
        onClick={() => tidy(canvas.current).catch(tellNotLoaded)}
      >
        <SparklesIcon />
      </BarButton>
      <button
        type="button"
        className="main-button"
        aria-label="Add step"
        aria-expanded={isOpen}
        onPointerEnter={preloadPicker}
        onFocus={preloadPicker}
        onClick={() => isPickerOpen.set(!isOpen)}
      >
        <PlusIcon /> <span className="not-small">Add step</span>
      </button>
    </div>
  );
}

function Zoom() {
  const percent = useStore(({ transform }) => Math.round(transform[2] * 100));
  return `${percent}%`;
}

const BarButton = ({
  name,
  ...props
}: { name: string } & ComponentProps<"button">) => (
  <button
    type="button"
    className="bar-button"
    aria-label={name}
    title={name}
    {...props}
  />
);
