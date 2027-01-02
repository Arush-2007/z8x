"use client";

import { useEffect, useRef } from "react";
import { showProblem } from "./help";

/**
 * Opens the pop-up of the `data-problem` around it as soon as something is wrong,
 * without a click on “Save”.
 */
export function PopUp({ problem }: { problem: string | null | undefined }) {
  const ref = useRef<HTMLSpanElement>(null);
  useEffect(() => {
    if (problem) showProblem(ref.current);
  }, [problem]);
  return <span ref={ref} hidden />;
}
