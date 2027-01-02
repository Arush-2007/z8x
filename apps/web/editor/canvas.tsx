"use client";

import {
  Background,
  BackgroundVariant,
  type IsValidConnection,
  Panel,
  ReactFlow,
  useStore,
  useStoreApi,
} from "@xyflow/react";
import { type RefObject, useEffect } from "react";
import { later } from "../components/later";
import { FIT_VIEW, hasOpenDialog } from "./canvas-actions";
import { CanvasBar } from "./canvas-bar";
import { useCanvasWatcher } from "./canvas-watcher";
import { useConnectionRule } from "./connection-rule";
import { DrawnLine } from "./drawn-line";
import { useDroppedStep } from "./dropped-step";
import { useEditor } from "./editor-context";
import { MAX_ZOOM, MIN_ZOOM } from "./lib/canvas-metrics";
import type { StepNode } from "./lib/draft";
import { useValue } from "./lib/value";
import { Notice } from "./notice";
import { ProblemList } from "./problem-list";
import { SmallMap } from "./small-map";
import { StepLine } from "./step-line";
import { StepNodeView } from "./step-node";
import { StepToolbars, useHoveredStep } from "./step-toolbars";
import { TestHint } from "./test-button";
import { useEditorShortcuts } from "./use-editor-shortcuts";

const FirstStep = later(() =>
  import("./first-step").then((loaded) => loaded.FirstStep),
);

/** How a workflow is framed when it is opened: never larger than it is. */
export const OPENING_VIEW = { ...FIT_VIEW, maxZoom: 1 } as const;

// React Flow draws everything again when one of these becomes a new object.
const nodeTypes = { step: StepNodeView };
const edgeTypes = { step: StepLine };
const defaultEdgeOptions = { type: "step" };
const deleteKeys = ["Delete", "Backspace"];
const severalKeys = ["Shift", "Meta", "Control"];
const openingViewport = { x: 0, y: 0, zoom: OPENING_VIEW.maxZoom };
/** The middle button always moves the canvas, and so does the space bar. */
const MIDDLE_BUTTON = [1];
/** Further than a hand trembles in a click. */
const DRAG_AFTER = 4;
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
  const { tool } = useEditor();
  const isMoving = useValue(tool) === "move";
  const drop = useDroppedStep();
  const hover = useHoveredStep();
  const whyNot = useConnectionRule();
  const isValidConnection: IsValidConnection = (line) => whyNot(line) === null;
  const isEmpty = useStore(({ nodes }) => nodes.length === 0);
  useFarAway(element);

  return (
    // biome-ignore lint/a11y/noStaticElementInteractions: steps from the list are dropped here
    <div
      ref={element}
      className="canvas-area"
      data-tool={isMoving ? "move" : "select"}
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
        connectionLineComponent={DrawnLine}
        isValidConnection={isValidConnection}
        onBeforeDelete={mayDelete}
        deleteKeyCode={deleteKeys}
        multiSelectionKeyCode={severalKeys}
        selectionKeyCode={null}
        nodeDragThreshold={DRAG_AFTER}
        onNodeMouseEnter={(event, { id }) => hover.enter(id, event.buttons)}
        onNodeMouseLeave={hover.leave}
        defaultViewport={openingViewport}
        fitView
        fitViewOptions={OPENING_VIEW}
        minZoom={MIN_ZOOM}
        maxZoom={MAX_ZOOM}
        panOnScroll
        panOnDrag={isMoving || MIDDLE_BUTTON}
        selectionOnDrag={!isMoving}
        // The colours come from the theme of the app.
        colorMode="light"
      >
        <Background
          variant={BackgroundVariant.Dots}
          gap={24}
          size={1.5}
          // On a layer of its own, so that moving a step does not draw it again.
          className="will-change-transform"
          color="var(--dots)"
        />
        <StepToolbars hover={hover} />
        <Panel position="top-center">
          <Notice />
        </Panel>
        <Panel position="top-right">
          <ProblemList />
        </Panel>
      </ReactFlow>
      {isEmpty && <FirstStep canvas={element} />}
      <div className="canvas-foot">
        <TestHint />
        <CanvasBar canvas={element} />
      </div>
      <SmallMap />
    </div>
  );
}

/** With less, the names of steps begin to touch, so their kinds are hidden. */
const FAR = 0.6;

/** Marks the canvas while it is small. Only crossing the limit changes anything. */
function useFarAway(canvas: RefObject<HTMLDivElement | null>) {
  const store = useStoreApi();
  useEffect(() => {
    const mark = () =>
      canvas.current?.toggleAttribute(
        "data-far",
        store.getState().transform[2] < FAR,
      );
    mark();
    return store.subscribe(mark);
  }, [canvas, store]);
}
