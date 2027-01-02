"use client";

import { useStore } from "@xyflow/react";
import { PlayIcon } from "lucide-react";
import { later } from "../components/later";
import { toast } from "../components/toast";
import { useHint } from "../components/use-hint";
import { useChange } from "../lib/use-change";
import { testRunAction } from "./actions";
import { useEditor } from "./editor-context";
import type { StepNode } from "./lib/draft";
import { stopsRunning } from "./lib/shown-check";
import { useValue } from "./lib/value";

const NeedsEvent = later(() =>
  import("./test-hints").then((loaded) => loaded.NeedsEvent),
);
const ToFinish = later(() =>
  import("./test-hints").then((loaded) => loaded.ToFinish),
);

/** Only a workflow that starts by hand can be tried from here. */
function useCanTest() {
  const { nodeOf } = useEditor();
  return useStore(({ nodes }) =>
    nodes.some(
      ({ data }) => nodeOf(data as StepNode["data"])?.start === "manual",
    ),
  );
}

/** Says how to try a workflow that the button cannot start. */
export function TestHint() {
  const { session } = useEditor();
  const needsEvent = useValue(session.check, (check) => check.needsEvent);
  if (!useCanTest() || !needsEvent) return null;
  return <NeedsEvent {...needsEvent} />;
}

/** Runs the draft as it is on the canvas, without publishing it. */
export function TestButton() {
  const canTest = useCanTest();
  const { session, workflowId } = useEditor();
  const { problems, needsEvent } = useValue(session.check);
  const { isPending, run } = useChange();
  const stopping = problems.filter(stopsRunning);
  const isBlocked = stopping.length > 0;
  const { hint, hintProps } = useHint(
    isBlocked && <ToFinish problems={stopping.map(({ message }) => message)} />,
    { side: "bottom" },
  );

  if (!canTest || needsEvent) return null;

  const execute = () =>
    run(
      () =>
        session.whenSaved((revision) => testRunAction(workflowId, revision)),
      (answer) => {
        if ("problems" in answer) {
          session.refusal.set({
            title: "This workflow cannot run yet",
            problems: answer.problems,
          });
        }
        if (answer.result !== "started") return;
        session.refusal.set(null);
        toast.success(`Workflow "${session.name.get()}" executed`);
      },
    );

  return (
    // A disabled button gets no pointer, so the hint belongs to what is around it.
    <span className="relative inline-flex" {...hintProps}>
      <button
        type="button"
        className="main-button"
        aria-label="Test workflow"
        onClick={execute}
        disabled={isPending || isBlocked}
      >
        <PlayIcon /> <span className="not-small">Test workflow</span>
      </button>
      {hint}
    </span>
  );
}
