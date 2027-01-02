"use client";

import Link from "next/link";
import type { RunView, StepLine } from "../runs/run-view";
import { useCanvasActions } from "./canvas-actions";
import { useEditor } from "./editor-context";
import { type RunText, runText } from "./lib/run-text";
import { NoticeBox } from "./notice-box";

/** How the run on the canvas is doing. Closing it takes the run off the canvas. */
export function RunNotice({ run }: { run: RunView }) {
  const { shownRun, hiddenRun, stepStates, session } = useEditor();
  const { select } = useCanvasActions();
  const { step, ...text }: RunText = runText(run);
  const close = () => {
    hiddenRun.set(run.id);
    shownRun.set(null);
    stepStates.set({});
  };
  const isOnCanvas = ({ id }: StepLine) =>
    session.draft.steps.some((step) => step.id === id);
  return (
    <NoticeBox
      {...text}
      onClose={close}
      action={
        <>
          {step && isOnCanvas(step) && (
            <button
              type="button"
              className="notice-link"
              onClick={() => select(step.id)}
            >
              View step
            </button>
          )}
          {run.question ? (
            <a className="notice-link" href={run.question}>
              Answer
            </a>
          ) : (
            <Link
              className="notice-link"
              href={`/executions/${run.id}`}
              prefetch={false}
            >
              Open run
            </Link>
          )}
        </>
      }
    />
  );
}
