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
  const { workflowId, stepStates, shownRun, hiddenRun } = useEditor();
  useEffect(() => {
    // The session may still have the states of an earlier visit.
    stepStates.set({});
    let isFirst = true;
    return watchRun(`/workflows/${workflowId}/live`, (run) => {
      if (isFirst && run?.isOver) hiddenRun.set(run.id);
      isFirst = false;
      // An event that only waits for a person has not run.
      if (!run || run.event || run.id === hiddenRun.get()) return;
      // The run may be of an older version. Steps that only one of them has stay
      // as they are.
      stepStates.set(run.states);
      shownRun.set(run);
    });
  }, [workflowId, stepStates, shownRun, hiddenRun]);
  return null;
}
