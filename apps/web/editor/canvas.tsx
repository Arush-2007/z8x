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
import { type RefObject, useEffect, useState } from "react";
import { later } from "../components/later";
import { toast } from "../components/toast";
import {
  hasOpenDialog,
  loadBoxes,
  loadPasteSteps,
  loadTidy,
  OPENING_VIEW,
} from "./canvas-actions";
import { CanvasBar } from "./canvas-bar";
import { useCanvasWatcher } from "./canvas-watcher";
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
const Boxes = later(() => loadBoxes().then((loaded) => loaded.Boxes));
const DrawnLine = later(() =>
  import("./drawn-line").then((loaded) => loaded.DrawnLine),
);
let rule: typeof import("./connection-rule") | undefined;
const loadRule = () =>
  void import("./connection-rule").then(
    (loaded) => {
      rule = loaded;
    },
    () => {},
  );
/** What a person may need as soon as the pointer comes to the canvas. */
const preloadTools = () => {
  StepToolbars.preload();
  LineToolbar.preload();
  DrawnLine.preload();
  // Who needs it is told when it fails.
  loadTidy().catch(() => {});
  loadPasteSteps().catch(() => {});
  loadRule();
};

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
  const editor = useEditor();
  const { tool, hoveredStep, session, shownRun, boxView } = editor;
  const hasRun = useValue(shownRun, (run) => run !== null);
  const isRefused = useValue(session.refusal, (refusal) => refusal !== null);
  const isMoving = useValue(tool) === "move";
  const hover = useHoveredStep();
  const store = useStoreApi<StepNode>();
  // The code of the rule comes with the pointer, like that of the drawn line.
  const isValidConnection: IsValidConnection = (line) =>
    rule?.reasonAgainst(line, editor, store.getState()) === null;
  const isEmpty = useStore(({ nodes }) => nodes.length === 0);
  const isHovered = useValue(hoveredStep, (id) => id !== null);
  const needsToolbars =
    useStore(({ nodes }) => nodes.some(({ selected }) => selected)) ||
    isHovered;
  useFarAway(element);
  const hasBoxes = useValue(session.history, ({ present }) =>
    Boolean(present.boxes),
  );
  // Nobody should see the steps of a folded box before the box.
  const [isWaiting, setIsWaiting] = useState(hasBoxes);
  const stopWaiting = () => setIsWaiting(false);

  return (
    <div
      ref={element}
      className="canvas-area"
      data-tool={isMoving ? "move" : "select"}
      data-run={hasRun || undefined}
      data-waiting={isWaiting || undefined}
      onPointerEnter={preloadTools}
    >
      <ReactFlow
        {...initial}
        nodeTypes={nodeTypes}
        edgeTypes={edgeTypes}
        defaultEdgeOptions={defaultEdgeOptions}
        connectionLineComponent={DrawnLine}
        isValidConnection={isValidConnection}
        // A step is then easy to hit everywhere, and not only where the line ends.
        onConnectStart={(_, { handleType }) => {
          loadRule();
          element.current?.setAttribute("data-drawing", `${handleType}`);
        }}
        onConnectEnd={() => element.current?.removeAttribute("data-drawing")}
        // A hand that trembles on a “+” only clicks.
        connectionDragThreshold={DRAG_AFTER}
        // Who drags a line sees the reason beside it.
        onClickConnectEnd={(_, { isValid, fromNode, toNode }) => {
          if (isValid || !fromNode || !toNode) return;
          const reason = rule?.reasonAgainst(
            { source: fromNode.id, target: toNode.id },
            editor,
            store.getState(),
          );
          if (reason) toast.error(reason, { id: "invalid-connection" });
        }}
        // Keys that are pressed in a dialog must not delete a step behind it.
        onBeforeDelete={async (canvas) =>
          !hasOpenDialog() && (boxView.get()?.mayDelete(canvas) ?? true)
        }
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
        {hasBoxes && (
          <Boxes
            isWaiting={isWaiting}
            onReady={stopWaiting}
            onFailed={stopWaiting}
          />
        )}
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
