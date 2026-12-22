"use client";

import { useEffect, useState } from "react";
import type { RunView } from "./run-view";

/**
 * Keeps a run up to date for as long as the stream at `address` goes on, or shows
 * `first` as it is when there is no address. The browser connects again by itself.
 *
 * A hidden tab lets go of its stream, because a browser opens only a few at once.
 */
export function useLiveRun(
  address: string | null,
  first: RunView | null,
): RunView | null {
  const [run, setRun] = useState(first);
  // The page was read again after a change, which may be the last there is.
  useEffect(() => setRun(first), [first]);

  useEffect(() => {
    if (address === null) return;
    let stream: EventSource | undefined;
    let isFinished = false;
    const isOneRun = address.startsWith("/executions/");
    const update = () => {
      if (document.hidden || isFinished) {
        stream?.close();
        stream = undefined;
        return;
      }
      if (stream) return;
      stream = new EventSource(address);
      stream.onmessage = ({ data }) => {
        const now: RunView | null = JSON.parse(data);
        isFinished = isOneRun && (now === null || now.isOver);
        // Otherwise the browser would connect again to a run that has ended.
        if (isFinished) update();
        setRun(now);
      };
    };
    update();
    document.addEventListener("visibilitychange", update);
    return () => {
      isFinished = true;
      update();
      document.removeEventListener("visibilitychange", update);
    };
  }, [address]);

  return run;
}

/** The latest run of a workflow, whatever started it. Null while there is none. */
export const useLatestRun = (workflowId: string) =>
  useLiveRun(`/workflows/${workflowId}/live`, null);
