"use client";

import { NodeToolbar, useReactFlow, useStore } from "@xyflow/react";
import { CopyIcon, EllipsisIcon, PencilIcon, Trash2Icon } from "lucide-react";
import { useEffect, useRef } from "react";
import { useCanvasActions } from "./canvas-actions";
import { useEditor } from "./editor-context";
import { useValue } from "./lib/value";

const STAYS = 150;

/** Keeps the toolbar of a step while the pointer crosses the gap to it. */
export function useHoveredStep() {
  const { hoveredStep } = useEditor();
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined);
  useEffect(() => () => clearTimeout(timer.current), []);
  return {
    enter: (id: string, buttons: number) => {
      clearTimeout(timer.current);
      // Somebody drags something over it.
      if (buttons === 0) hoveredStep.set(id);
    },
    leave: () => {
      clearTimeout(timer.current);
      timer.current = setTimeout(() => hoveredStep.set(null), STAYS);
    },
  };
}

/**
 * What can be done with the step under the pointer, or with those that are
 * selected. It is drawn once for the canvas and not in each step, so that
 * pointing at a step or selecting it redraws no step.
 */
export function StepToolbars({
  hover: { enter, leave },
}: {
  hover: ReturnType<typeof useHoveredStep>;
}) {
  const { hoveredStep, isLineOpen } = useEditor();
  const hovered = useValue(hoveredStep);
  const isCovering = useValue(isLineOpen);
  // As a text, so that it stays the same while nothing changes.
  const selected = useStore(({ nodes }) =>
    nodes.some(({ dragging }) => dragging)
      ? null
      : nodes.flatMap(({ id, selected }) => (selected ? [id] : [])).join("\n"),
  );
  // While steps are moved, it would only be in the way.
  if (selected === null || isCovering) return null;
  const ids = selected === "" ? [] : selected.split("\n");
  return (
    <>
      {ids.length === 1 && ids[0] && <OneStep id={ids[0]} />}
      {ids.length > 1 && <SeveralSteps ids={ids} />}
      {hovered && !ids.includes(hovered) && (
        <NodeToolbar nodeId={hovered} isVisible offset={2}>
          {/* biome-ignore lint/a11y/noStaticElementInteractions: it only keeps its buttons open */}
          <div
            className="floating-bar step-toolbar"
            onMouseEnter={() => enter(hovered, 0)}
            onMouseLeave={leave}
          >
            <EditButton id={hovered} />
            <MoreButton id={hovered} />
          </div>
        </NodeToolbar>
      )}
    </>
  );
}

function EditButton({ id }: { id: string }) {
  const { openStep, preloadStepPanel } = useEditor();
  return (
    <button
      type="button"
      className="bar-button has-text"
      onPointerEnter={preloadStepPanel}
      onFocus={preloadStepPanel}
      onClick={() => openStep.set(id)}
    >
      <PencilIcon /> Edit
    </button>
  );
}

function MoreButton({ id }: { id: string }) {
  const { setNodes } = useReactFlow();
  return (
    <button
      type="button"
      className="bar-button"
      aria-label="Copy or delete"
      title="Copy or delete"
      // The toolbar of a selected step has both.
      onClick={() =>
        setNodes((nodes) =>
          nodes.map((node) =>
            Boolean(node.selected) === (node.id === id)
              ? node
              : { ...node, selected: node.id === id },
          ),
        )
      }
    >
      <EllipsisIcon />
    </button>
  );
}

function OneStep({ id }: { id: string }) {
  return (
    <NodeToolbar nodeId={id} isVisible offset={2}>
      <div className="floating-bar step-toolbar">
        <EditButton id={id} />
        <span className="bar-rule" />
        <CopyAndDelete ids={[id]} />
      </div>
    </NodeToolbar>
  );
}

function SeveralSteps({ ids }: { ids: string[] }) {
  return (
    <NodeToolbar nodeId={ids} isVisible offset={20}>
      <div className="floating-bar step-toolbar is-wide">
        <span className="bar-count">{ids.length} selected</span>
        <span className="bar-rule" />
        <CopyAndDelete ids={ids} withTexts />
      </div>
    </NodeToolbar>
  );
}

function CopyAndDelete({
  ids,
  withTexts = false,
}: {
  ids: string[];
  withTexts?: boolean;
}) {
  const { deleteElements } = useReactFlow();
  const { duplicate } = useCanvasActions();
  return (
    <>
      <button
        type="button"
        className="bar-button has-text"
        aria-label="Copy"
        title="Make a copy (Ctrl+D)"
        onClick={duplicate}
      >
        <CopyIcon />
        {withTexts && "Copy"}
      </button>
      <span className="bar-rule" />
      <button
        type="button"
        className="bar-button has-text is-delete"
        aria-label="Delete"
        title="Delete"
        onClick={() =>
          void deleteElements({ nodes: ids.map((id) => ({ id })) })
        }
      >
        <Trash2Icon />
        {withTexts && "Delete"}
      </button>
    </>
  );
}
