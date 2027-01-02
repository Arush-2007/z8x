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
import { SearchIcon } from "lucide-react";
import { type RefObject, useEffect } from "react";
import { later } from "../components/later";
import { toast } from "../components/toast";
import {
  FIT_VIEW,
  hasOpenDialog,
  loadCopySteps,
  loadTidy,
} from "./canvas-actions";
import { CanvasBar } from "./canvas-bar";
import { useCanvasWatcher } from "./canvas-watcher";
import { useConnectionRule } from "./connection-rule";
import { useEditor } from "./editor-context";
import { useHoveredStep } from "./hovered-step";
import { MAX_ZOOM, MIN_ZOOM } from "./lib/canvas-metrics";
import type { StepNode } from "./lib/draft";
import { useValue } from "./lib/value";
import { Notice } from "./notice";
import { SmallMap } from "./small-map";
import { LineToolbar, StepLine } from "./step-line";
import { StepNodeView } from "./step-node";
import { TestHint } from "./test-button";
import { useEditorShortcuts } from "./use-editor-shortcuts";

const FirstStep = later(() =>
  import("./first-step").then((loaded) => loaded.FirstStep),
);

const StepToolbars = later(() =>
  import("./step-toolbars").then((loaded) => loaded.StepToolbars),
);
const ProblemList = later(() =>
  import("./problem-list").then((loaded) => loaded.ProblemList),
);
const DrawnLine = later(() =>
  import("./drawn-line").then((loaded) => loaded.DrawnLine),
);
/** What a person may need as soon as the pointer comes to the canvas. */
const preloadTools = () => {
  StepToolbars.preload();
  LineToolbar.preload();
  DrawnLine.preload();
  // Who needs it is told when it fails.
  loadTidy().catch(() => {});
  loadCopySteps().catch(() => {});
};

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
  const { tool, hoveredStep, session, shownRun } = useEditor();
  const hasRun = useValue(shownRun, (run) => run !== null);
  const isRefused = useValue(session.refusal, (refusal) => refusal !== null);
  const isMoving = useValue(tool) === "move";
  const hover = useHoveredStep();
  const whyNot = useConnectionRule();
  const isValidConnection: IsValidConnection = (line) => whyNot(line) === null;
  const isEmpty = useStore(({ nodes }) => nodes.length === 0);
  const isHovered = useValue(hoveredStep, (id) => id !== null);
  const needsToolbars =
    useStore(({ nodes }) => nodes.some(({ selected }) => selected)) ||
    isHovered;
  useFarAway(element);

  return (
    <div
      ref={element}
      className="canvas-area"
      data-tool={isMoving ? "move" : "select"}
      data-run={hasRun || undefined}
      onPointerEnter={preloadTools}
    >
      <ReactFlow
        {...initial}
        nodeTypes={nodeTypes}
        edgeTypes={edgeTypes}
        defaultEdgeOptions={defaultEdgeOptions}
        connectionLineComponent={DrawnLine}
        isValidConnection={isValidConnection}
        // Who drags a line sees the reason beside it.
        onClickConnectEnd={(_, { isValid, fromNode, toNode }) => {
          if (isValid || !fromNode || !toNode) return;
          const reason = whyNot({ source: fromNode.id, target: toNode.id });
          if (reason) toast.error(reason, { id: "invalid-connection" });
        }}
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
        {needsToolbars && <StepToolbars hover={hover} />}
        <Panel position="top-center" className="canvas-notices">
          <Notice />
          {isRefused && <ProblemList />}
        </Panel>
      </ReactFlow>
      {isEmpty ? <FirstStep canvas={element} /> : <FindButton />}
      <div className="canvas-foot">
        <TestHint />
        <CanvasBar canvas={element} />
      </div>
      <SmallMap />
    </div>
  );
}

function FindButton() {
  const { isFindOpen, preloadFindStep } = useEditor();
  return (
    <button
      type="button"
      className="floating-bar find-button"
      aria-label="Find a step"
      aria-keyshortcuts="Control+F"
      onPointerEnter={preloadFindStep}
      onFocus={preloadFindStep}
      onClick={() => isFindOpen.set(true)}
    >
      <SearchIcon />
      <span>Find a step</span>
      <kbd>Ctrl F</kbd>
    </button>
  );
}

/** With less, the names of steps begin to touch, so their kinds are hidden. */
const FAR = 0.65;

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
