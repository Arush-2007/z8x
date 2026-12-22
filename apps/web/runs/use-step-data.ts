"use client";

import { useEffect, useState } from "react";
import type { StepData } from "./step-data";

/** Reads a step's data while `isOpen`, and again whenever `version` changes. */
export function useStepData(
  { runId, stepId, version }: Record<"runId" | "stepId" | "version", string>,
  isOpen: boolean,
): StepData | "loading" | "failed" {
  const [data, setData] = useState<StepData | "loading" | "failed">("loading");

  // biome-ignore lint/correctness/useExhaustiveDependencies: `version` says when to read again
  useEffect(() => {
    if (!isOpen) return;
    const gone = new AbortController();
    fetch(`/executions/${runId}/steps/${encodeURIComponent(stepId)}`, {
      signal: gone.signal,
    })
      .then((answer) => (answer.ok ? answer.json() : "failed"))
      .then(setData)
      .catch(() => {
        if (!gone.signal.aborted) setData("failed");
      });
    return () => gone.abort();
  }, [runId, stepId, version, isOpen]);

  return data;
}
