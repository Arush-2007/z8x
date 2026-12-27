"use client";

import { ReactFlowProvider, useStore } from "@xyflow/react";
import { useEffect, useRef, useState } from "react";
import { later } from "../components/later";
import "@xyflow/react/dist/style.css";
import { BottomBar } from "./bottom-bar";
import { Canvas, OPENING_VIEW } from "./canvas";
import { useCanvasActions } from "./canvas-actions";
import {
  EditorContext,
  type EditorContextValue,
  useEditor,
} from "./editor-context";
import { EditorHeader } from "./editor-header";
import { MAX_ZOOM, MIN_ZOOM } from "./lib/canvas-metrics";
import { fromDraft, type StepNode } from "./lib/draft";
import { earlierSteps } from "./lib/earlier-steps";
import { type EditorNodes, keyOfNode, newestNodes } from "./lib/nodes";
import { useValue, Value } from "./lib/value";
import { LiveSteps } from "./live-steps";
import { type EditorPage, openSession } from "./session";
import type { ReturnedLogin } from "./step-panel-props";

const NodePicker = later(() =>
  import("./node-picker").then((loaded) => loaded.NodePicker),
);
const StepPanel = later(() =>
  import("./panel/step-panel").then((loaded) => loaded.StepPanel),
);

/** The editor of one workflow. React Flow has the only copy of the canvas. */
export function Editor({
  page,
  nodes,
}: {
  page: EditorPage;
  nodes: EditorNodes;
}) {
  // Both are made once. The page may come again, such as after a rename, and must
  // not replace what is on the canvas.
  const [editor] = useState(() => contextOf(page, nodes));
  const [initial] = useState(() => {
    const canvas = fromDraft(editor.session.draft);
    return { defaultNodes: canvas.nodes, defaultEdges: canvas.edges };
  });
  const canvas = useRef<HTMLDivElement>(null);
  // But a plan that has ended, or goes on again, is shown. Nothing here changes it,
  // while the rest of the page may be older than what the person did meanwhile.
  const { planEnd } = page.pause;
  useEffect(() => editor.session.showPlanEnd(planEnd), [editor, planEnd]);

  return (
    <EditorContext value={editor}>
      <ReactFlowProvider
        {...initial}
        fitView
        initialFitViewOptions={OPENING_VIEW}
        initialMinZoom={MIN_ZOOM}
        initialMaxZoom={MAX_ZOOM}
      >
        <div className="flex min-h-0 flex-1 flex-col overflow-hidden">
          <EditorHeader />
          <div className="flex min-h-0 flex-1 flex-col overflow-hidden border border-border/70 bg-card shadow-sm">
            <Canvas element={canvas} initial={initial} />
            <BottomBar canvas={canvas} />
          </div>
        </div>
        <LiveSteps />
        <OpenPicker />
        <OpenStep />
      </ReactFlowProvider>
    </EditorContext>
  );
}

function contextOf(page: EditorPage, nodes: EditorNodes): EditorContextValue {
  const session = openSession(page);
  const { descriptions, icons, branches } = nodes;
  const byKey = new Map(descriptions.map((node) => [keyOfNode(node), node]));
  return {
    workflowId: page.workflowId,
    session,
    stepStates: session.stepStates,
    nodeOf: (step) => byKey.get(keyOfNode(step)),
    newest: newestNodes(descriptions),
    iconOf: (step) => icons[keyOfNode(step)],
    newStepBranchesOf: (step) => branches[keyOfNode(step)] ?? [],
    openStep: new Value<string | null>(null),
    isPickerOpen: new Value(false),
    preloadPicker: NodePicker.preload,
    preloadStepPanel: StepPanel.preload,
  };
}

function OpenPicker() {
  const { isPickerOpen } = useEditor();
  const isOpen = useValue(isPickerOpen);
  const [wasOpen, setWasOpen] = useState(isOpen);
  if (isOpen && !wasOpen) setWasOpen(true);
  const close = () => isPickerOpen.set(false);
  // It stays after the first time, so that it can slide out.
  return wasOpen ? (
    <NodePicker open={isOpen} onClose={close} onFailed={close} />
  ) : null;
}

/** The settings of the step that was opened with a double click or the gear. */
function OpenStep() {
  const { openStep } = useEditor();
  const id = useValue(openStep);
  const [returned, setReturned] = useState<ReturnedLogin | null>(null);

  useEffect(() => {
    const back = returnedLogin(window.location.search);
    if (!back) return;
    // Loading the page again must not open the step again.
    window.history.replaceState(null, "", window.location.pathname);
    setReturned(back);
  }, []);
  // Afterwards, so that the panel has it when it is first drawn.
  useEffect(() => {
    if (returned) openStep.set(returned.stepId);
  }, [returned, openStep]);

  return id === null ? null : (
    <StepSettings
      key={id}
      id={id}
      returned={returned?.stepId === id ? returned : null}
      onClosed={() => setReturned(null)}
    />
  );
}

/** Where `/connections/callback` brings people back to, and with what. */
function returnedLogin(search: string): ReturnedLogin | null {
  const query = new URLSearchParams(search);
  const stepId = query.get("step");
  return stepId === null
    ? null
    : {
        stepId,
        connectionId: query.get("connection"),
        answer: query.get("login"),
        missing: query.get("missing"),
      };
}

function StepSettings({
  id,
  returned,
  onClosed,
}: {
  id: string;
  returned: ReturnedLogin | null;
  onClosed: () => void;
}) {
  const { session, nodeOf, openStep, workflowId } = useEditor();
  const { change } = useCanvasActions();
  const problems = useValue(session.check, (check) => check.problemsOf[id]);
  const data = useStore(
    ({ nodes }) =>
      nodes.find((node) => node.id === id)?.data as
        | StepNode["data"]
        | undefined,
  );
  const node = data && nodeOf(data);
  const close = () => {
    openStep.set(null);
    onClosed();
  };
  // Somebody undid the step, or its node no longer exists.
  if (!node) return null;
  const { draft } = session;
  return (
    <StepPanel
      step={{ id, ...data }}
      node={node}
      earlierSteps={earlierSteps(draft, id).flatMap((step) => {
        const earlier = nodeOf(step);
        return earlier ? [{ step, node: earlier }] : [];
      })}
      usedNames={draft.steps.flatMap((step) =>
        step.id === id ? [] : [step.name],
      )}
      problems={problems ?? NONE}
      workflowId={workflowId}
      onSave={(changed, follow) => change(id, changed, follow)}
      onClose={close}
      saveDraft={() => session.saver.flush()}
      returned={returned}
      onFailed={close}
    />
  );
}

const NONE: never[] = [];
