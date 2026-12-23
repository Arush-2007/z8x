"use client";

import { useEffect, useState } from "react";
import type { RunView } from "./run-view";
import { watchRun } from "./watch-run";

/**
 * Keeps a run up to date for as long as the stream at `address` goes on, or shows
 * `first` as it is when there is no address.
 */
export function useLiveRun(
  address: string | null,
  first: RunView,
): RunView | null {
  const [run, setRun] = useState<RunView | null>(first);
  // The page was read again after a change. While the run goes on, the stream
  // tells of that too, and may already have told of something newer.
  useEffect(() => {
    if (first.isAllOver) setRun(first);
  }, [first]);
  useEffect(
    () => (address === null ? undefined : watchRun(address, setRun)),
    [address],
  );
  return run;
}
