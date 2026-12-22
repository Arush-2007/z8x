"use client";

import { useEffect } from "react";
import { watchRun } from "../runs/watch-run";
import { useEditor } from "./editor-context";

/**
 * Shows on the canvas how the latest run is doing, whatever started it. A run that
 * was over before the editor opened is not shown, because the person may have come
 * to change what went wrong in it. Draws nothing itself.
 */
export function LiveSteps() {
  const { workflowId, stepStates } = useEditor();
  useEffect(() => {
    // The session may still have the states of an earlier visit.
    stepStates.set({});
    let isFirst = true;
    let oldRunId: string | undefined;
    return watchRun(`/workflows/${workflowId}/live`, (run) => {
      if (isFirst && run?.isOver) oldRunId = run.id;
      isFirst = false;
      // The run may be of an older version. Steps that only one of them has stay
      // as they are.
      if (run && run.id !== oldRunId) stepStates.set(run.states);
    });
  }, [workflowId, stepStates]);
  return null;
}
