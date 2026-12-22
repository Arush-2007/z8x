"use client";

import { MiniMap, useReactFlow } from "@xyflow/react";
import {
  LocateFixedIcon,
  MinusIcon,
  PlusIcon,
  SparklesIcon,
  XIcon,
} from "lucide-react";
import type { DragEvent, RefObject } from "react";
import { FIT_VIEW, useCanvasActions } from "./canvas-actions";
import { useEditor } from "./editor-context";
import { useValue } from "./lib/value";
import type { StagedNode } from "./session";
import { StepIcon } from "./step-icon";

/** What a node from the tray carries while it is dragged. */
export const STAGED_NODE = "application/x-staged-node";

/** Below the canvas, so that neither part covers a step. */
export function BottomBar({
  canvas,
}: {
  canvas: RefObject<HTMLDivElement | null>;
}) {
  return (
    <div className="flex h-editor-bar shrink-0 items-center justify-between gap-4 border-t border-border/70 bg-background px-4">
      <StagingTray />
      <SmallMap canvas={canvas} />
    </div>
  );
}

/** Nodes from the picker wait here until the person drags them to the canvas. */
function StagingTray() {
  const { session } = useEditor();
  const staged = useValue(session.staged);
  return (
    // biome-ignore lint/a11y/noStaticElementInteractions: a node that is dropped back stays in the tray
    <div
      onDrop={(event) => event.preventDefault()}
      onDragOver={(event) => event.preventDefault()}
      className="flex h-editor-tray min-w-0 flex-1 flex-col gap-2 rounded-xl border-2 border-primary bg-card p-3 shadow-sm"
    >
      <span className="text-center text-xs font-medium text-muted-foreground">
        Drag the node to Canvas to use.
      </span>
      <div className="flex flex-1 flex-wrap content-start gap-2 overflow-y-auto pr-1">
        {staged.map((node) => (
          <StagedChip key={node.id} staged={node} />
        ))}
      </div>
    </div>
  );
}

function StagedChip({ staged }: { staged: StagedNode }) {
  const { session, newest } = useEditor();
  const node = newest.get(staged.type);
  if (!node) return null;
  const drag = (event: DragEvent) => {
    event.dataTransfer.setData(STAGED_NODE, staged.id);
    event.dataTransfer.effectAllowed = "move";
  };
  const remove = () =>
    session.staged.set(
      session.staged.get().filter(({ id }) => id !== staged.id),
    );
  return (
    // biome-ignore lint/a11y/noStaticElementInteractions: it can only be dragged
    <div
      draggable
      onDragStart={drag}
      className="group flex shrink-0 cursor-grab items-center gap-2 rounded-lg border border-border/70 bg-background px-3 py-2 shadow-sm transition-colors hover:border-primary active:cursor-grabbing"
    >
      <StepIcon node={node} />
      <span className="whitespace-nowrap text-xs font-medium">{node.name}</span>
      <button
        type="button"
        aria-label={`Remove ${node.name} from the tray`}
        onClick={remove}
        className="ml-1 rounded-sm text-muted-foreground opacity-0 transition-opacity hover:text-foreground group-hover:opacity-100 focus-visible:opacity-100"
      >
        <XIcon className="size-3.5" />
      </button>
    </div>
  );
}

const CONTROL =
  "flex items-center justify-center rounded-md border border-border/70 bg-card text-foreground shadow-sm transition-colors hover:bg-accent hover:text-accent-foreground";

function SmallMap({ canvas }: { canvas: RefObject<HTMLDivElement | null> }) {
  const { zoomIn, zoomOut, fitView } = useReactFlow();
  const { tidy } = useCanvasActions();
  return (
    <div className="relative shrink-0">
      <MiniMap
        className="!static !m-0 !h-editor-tray !rounded-xl !border-2 !border-primary !bg-card"
        maskColor="transparent"
        pannable
        zoomable
      />
      <div className="absolute top-1.5 right-1.5 flex flex-col gap-1">
        <button
          type="button"
          aria-label="Zoom in"
          onClick={() => void zoomIn({ duration: 200 })}
          className={`${CONTROL} size-editor-control`}
        >
          <PlusIcon className="size-editor-control-icon" />
        </button>
        <button
          type="button"
          aria-label="Zoom out"
          onClick={() => void zoomOut({ duration: 200 })}
          className={`${CONTROL} size-editor-control`}
        >
          <MinusIcon className="size-editor-control-icon" />
        </button>
      </div>
      <div className="absolute right-1.5 bottom-1.5 flex justify-end gap-1">
        <button
          type="button"
          aria-label="Refine layout"
          title="Refine layout"
          onClick={() => tidy(canvas.current)}
          className={`${CONTROL} h-editor-control gap-1 px-2`}
        >
          <SparklesIcon className="size-editor-control-icon" />
        </button>
        <button
          type="button"
          aria-label="Center view"
          onClick={() => void fitView({ ...FIT_VIEW, duration: 300 })}
          className={`${CONTROL} h-editor-control gap-1 px-2`}
        >
          <LocateFixedIcon className="size-editor-control-icon" />
        </button>
      </div>
    </div>
  );
}
