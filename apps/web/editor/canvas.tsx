"use client";

import {
  Background,
  BackgroundVariant,
  type IsValidConnection,
  MarkerType,
  Panel,
  ReactFlow,
  useReactFlow,
  useStore,
  useStoreApi,
} from "@xyflow/react";
import { nextStepName } from "@z8x/core/references";
import { PlusIcon, Redo2Icon, Undo2Icon } from "lucide-react";
import { type DragEvent, type RefObject, useEffect } from "react";
import { toast } from "../components/toast";
import { Button } from "../components/ui/button";
import { STAGED_NODE } from "./bottom-bar";
import {
  FIT_VIEW,
  hasOpenDialog,
  ONE_MANUAL_TRIGGER,
  useCanvasActions,
} from "./canvas-actions";
import { useCanvasWatcher } from "./canvas-watcher";
import { DeletableEdge } from "./deletable-edge";
import { useEditor } from "./editor-context";
import { ExecuteButton } from "./execute-button";
import { MAX_ZOOM, MIN_ZOOM, SNAP_GRID } from "./lib/canvas-metrics";
import { invalidConnectionReason } from "./lib/connection-validation";
import type { StepNode } from "./lib/draft";
import { useValue } from "./lib/value";
import { Notice } from "./notice";
import { ProblemList } from "./problem-list";
import { StepNodeView } from "./step-node";
import { useEditorShortcuts } from "./use-editor-shortcuts";

/**
 * How a workflow is framed when it is opened. Without the lower limit, a single
 * step would fill the whole canvas.
 */
export const OPENING_VIEW = { ...FIT_VIEW, maxZoom: 1.4 } as const;

// React Flow draws everything again when one of these becomes a new object.
const nodeTypes = { step: StepNodeView };
const edgeTypes = { deletable: DeletableEdge };
const defaultEdgeOptions = {
  type: "deletable",
  markerEnd: { type: MarkerType.ArrowClosed, width: 18, height: 18 },
};
const deleteKeys = ["Delete", "Backspace"];
const snapGrid: [number, number] = [SNAP_GRID, SNAP_GRID];
const openingViewport = { x: 0, y: 0, zoom: OPENING_VIEW.maxZoom };
/** Keys that are pressed in a dialog must not delete a step behind it. */
const mayDelete = async () => !hasOpenDialog();

export function Canvas({
  element,
  initial,
}: {
  element: RefObject<HTMLDivElement | null>;
  /** The provider gets the same ones. Afterwards React Flow has the only copy. */
  initial: Pick<
    React.ComponentProps<typeof ReactFlow<StepNode>>,
    "defaultNodes" | "defaultEdges"
  >;
}) {
  useCanvasWatcher();
  useEditorShortcuts();
  useZoomVariable(element);
  const drop = useDrop();
  const isValidConnection = useConnectionCheck();
  const isEmpty = useStore(({ nodes }) => nodes.length === 0);

  return (
    // biome-ignore lint/a11y/noStaticElementInteractions: nodes from the tray are dropped here
    <div
      ref={element}
      className="relative flex-1"
      onDrop={drop}
      onDragOver={(event) => {
        event.preventDefault();
        event.dataTransfer.dropEffect = "move";
      }}
    >
      <ReactFlow
        {...initial}
        nodeTypes={nodeTypes}
        edgeTypes={edgeTypes}
        defaultEdgeOptions={defaultEdgeOptions}
        isValidConnection={isValidConnection}
        onBeforeDelete={mayDelete}
        deleteKeyCode={deleteKeys}
        defaultViewport={openingViewport}
        fitView
        fitViewOptions={OPENING_VIEW}
        minZoom={MIN_ZOOM}
        maxZoom={MAX_ZOOM}
        snapGrid={snapGrid}
        snapToGrid
        panOnScroll
        panOnDrag={false}
        selectionOnDrag
        // The colours come from the theme of the app.
        colorMode="light"
      >
        <Background
          variant={BackgroundVariant.Lines}
          gap={24}
          size={1}
          className="opacity-35"
          color="color-mix(in oklch, var(--primary) 22%, transparent)"
        />
        <Panel position="top-left">
          <div className="rounded-xl border-2 border-primary bg-card p-1 shadow-sm">
            <UndoRedoButtons />
          </div>
        </Panel>
        <Panel position="top-center">
          <Notice />
        </Panel>
        <Panel position="top-right" className="flex flex-col items-end gap-3">
          <div className="rounded-xl border-2 border-primary bg-card p-1 shadow-sm">
            <AddNodeButton />
          </div>
          <ProblemList />
        </Panel>
        <ExecutePanel />
      </ReactFlow>
      {isEmpty && <FirstStep />}
    </div>
  );
}

function UndoRedoButtons() {
  const { session } = useEditor();
  const { undo, redo } = useCanvasActions();
  const canUndo = useValue(session.history, ({ past }) => past.length > 0);
  const canRedo = useValue(session.history, ({ future }) => future.length > 0);
  return (
    <div className="flex gap-1">
      <Button
        type="button"
        size="icon"
        variant="outline"
        className="bg-background"
        aria-label="Undo"
        title="Undo"
        disabled={!canUndo}
        onClick={undo}
      >
        <Undo2Icon />
      </Button>
      <Button
        type="button"
        size="icon"
        variant="outline"
        className="bg-background"
        aria-label="Redo"
        title="Redo"
        disabled={!canRedo}
        onClick={redo}
      >
        <Redo2Icon />
      </Button>
    </div>
  );
}

function AddNodeButton() {
  const { isPickerOpen, preloadPicker } = useEditor();
  return (
    <Button
      type="button"
      size="icon"
      variant="outline"
      className="bg-background"
      aria-label="Add nodes"
      onPointerEnter={preloadPicker}
      onFocus={preloadPicker}
      onClick={() => isPickerOpen.set(true)}
    >
      <PlusIcon />
    </Button>
  );
}

/** The “+” box of a workflow without steps. It is no step, so it is never saved. */
function FirstStep() {
  const { isPickerOpen, preloadPicker } = useEditor();
  return (
    <div className="pointer-events-none absolute inset-0 flex items-center justify-center">
      <button
        type="button"
        aria-label="Add the first step"
        className="pointer-events-auto scale-[1.4] cursor-pointer rounded-sm border border-dashed border-gray-400 bg-card p-4 text-gray-400 hover:border-gray-500 hover:bg-gray-50"
        onPointerEnter={preloadPicker}
        onFocus={preloadPicker}
        onClick={() => isPickerOpen.set(true)}
      >
        <PlusIcon className="size-4" />
      </button>
    </div>
  );
}

function ExecutePanel() {
  const { nodeOf } = useEditor();
  const hasManualTrigger = useStore(({ nodes }) =>
    nodes.some(
      ({ data }) => nodeOf(data as StepNode["data"])?.start === "manual",
    ),
  );
  if (!hasManualTrigger) return null;
  return (
    <Panel position="bottom-center">
      <div className="rounded-full border border-border/70 bg-card p-1 shadow-sm">
        <ExecuteButton />
      </div>
    </Panel>
  );
}

/** Refuses a line that could never be followed, and says why. */
function useConnectionCheck(): IsValidConnection {
  const { nodeOf } = useEditor();
  const store = useStoreApi<StepNode>();
  return ({ source, target }) => {
    const reason = invalidConnectionReason(
      { source, target },
      (id) => {
        const node = store.getState().nodeLookup.get(id);
        return Boolean(node && nodeOf(node.data)?.start);
      },
      store.getState().edges,
    );
    // React Flow asks again and again. One id makes that one message.
    if (reason) toast.error(reason, { id: "invalid-connection" });
    return reason === null;
  };
}

/** Turns a node from the tray into a step where it is dropped. */
function useDrop() {
  const { session, newest } = useEditor();
  const { screenToFlowPosition } = useReactFlow();
  const { add, hasManualTrigger } = useCanvasActions();
  return (event: DragEvent) => {
    event.preventDefault();
    const id = event.dataTransfer.getData(STAGED_NODE);
    const all = session.staged.get();
    const node = newest.get(all.find((staged) => staged.id === id)?.type ?? "");
    if (!node) return;
    if (node.start === "manual" && hasManualTrigger()) {
      toast.error(ONE_MANUAL_TRIGGER, { id: "manual-trigger" });
      return;
    }
    add({
      id: crypto.randomUUID(),
      type: "step",
      position: screenToFlowPosition({ x: event.clientX, y: event.clientY }),
      data: {
        name: nextStepName(node.type, session.usedNames),
        type: node.type,
        version: node.version,
        connectionId: null,
        settings: {},
      },
    });
    session.staged.set(all.filter((staged) => staged.id !== id));
  };
}

/** Tells the style sheet the zoom, so that names keep their size without a redraw. */
function useZoomVariable(element: RefObject<HTMLDivElement | null>) {
  const store = useStoreApi();
  useEffect(() => {
    let last = 0;
    const write = () => {
      const [, , zoom] = store.getState().transform;
      if (zoom === last) return;
      last = zoom;
      element.current?.style.setProperty("--canvas-zoom", String(zoom));
    };
    write();
    return store.subscribe(write);
  }, [store, element]);
}
