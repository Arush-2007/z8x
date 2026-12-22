"use client";

import {
  BaseEdge,
  EdgeLabelRenderer,
  type EdgeProps,
  getBezierPath,
  useReactFlow,
} from "@xyflow/react";
import { XIcon } from "lucide-react";
import { useEffect, useRef, useState } from "react";

/**
 * A line with a button to delete it. The button is not inside the line's own
 * element, so hovering is kept here, and ends a moment later. Otherwise the button
 * would vanish on the way to it.
 */
export const DeletableEdge = ({
  id,
  sourceX,
  sourceY,
  targetX,
  targetY,
  sourcePosition,
  targetPosition,
  markerEnd,
  selected,
}: EdgeProps) => {
  const { deleteElements } = useReactFlow();
  const [hovered, setHovered] = useState(false);
  const closeTimer = useRef<ReturnType<typeof setTimeout> | null>(null);

  const [edgePath, labelX, labelY] = getBezierPath({
    sourceX,
    sourceY,
    sourcePosition,
    targetX,
    targetY,
    targetPosition,
  });

  const active = hovered || Boolean(selected);

  const open = () => {
    if (closeTimer.current) {
      clearTimeout(closeTimer.current);
      closeTimer.current = null;
    }
    setHovered(true);
  };
  const close = () => {
    if (closeTimer.current) clearTimeout(closeTimer.current);
    closeTimer.current = setTimeout(() => setHovered(false), 80);
  };

  useEffect(() => {
    return () => {
      if (closeTimer.current) clearTimeout(closeTimer.current);
    };
  }, []);

  return (
    <>
      <BaseEdge
        path={edgePath}
        markerEnd={markerEnd}
        interactionWidth={0}
        style={{
          strokeWidth: active ? 2.5 : 1.5,
          stroke: active
            ? "var(--primary)"
            : "color-mix(in oklch, var(--primary) 45%, var(--muted-foreground))",
        }}
      />
      {/* The thin line is hard to hit, so this wide one takes the pointer. */}
      {/* biome-ignore lint/a11y/noStaticElementInteractions: the Delete key removes a selected line too */}
      <path
        d={edgePath}
        fill="none"
        stroke="transparent"
        strokeWidth={20}
        style={{ cursor: "pointer" }}
        onMouseEnter={open}
        onMouseLeave={close}
      />
      <EdgeLabelRenderer>
        <button
          type="button"
          aria-label="Delete connection"
          className={`nodrag nopan absolute flex size-5 items-center justify-center rounded-full border border-border/70 bg-card text-muted-foreground shadow-sm transition-opacity hover:border-destructive hover:bg-destructive hover:text-destructive-foreground ${
            active ? "opacity-100" : "pointer-events-none opacity-0"
          }`}
          style={{
            transform: `translate(-50%, -50%) translate(${labelX}px, ${labelY}px)`,
            pointerEvents: active ? "all" : "none",
          }}
          onMouseEnter={open}
          onMouseLeave={close}
          onClick={(event) => {
            event.stopPropagation();
            void deleteElements({ edges: [{ id }] });
          }}
        >
          <XIcon className="size-3" />
        </button>
      </EdgeLabelRenderer>
    </>
  );
};
