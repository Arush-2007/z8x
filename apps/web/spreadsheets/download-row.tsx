"use client";

import { DownloadIcon, Loader2Icon } from "lucide-react";
import { type ReactNode, useEffect, useRef, useState } from "react";
import { askSpreadsheetAction } from "./actions";

const LOOK_EVERY_MS = 1_000;
const FAILED = "It could not be made. Try again.";

/** One line that makes a spreadsheet and downloads it when it is ready. */
export function DownloadRow({
  workflowId,
  month,
  label,
  children,
}: {
  workflowId: string;
  month: string;
  /** What a screen reader says of it. */
  label: string;
  children: ReactNode;
}) {
  const [isMaking, setIsMaking] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  const isGone = useRef(false);
  useEffect(() => {
    isGone.current = false;
    return () => {
      isGone.current = true;
    };
  }, []);

  const download = async () => {
    setIsMaking(true);
    setProblem(null);
    const answer = await makeSpreadsheet(
      workflowId,
      month,
      () => isGone.current,
    ).catch(() => ({ problem: FAILED }));
    if (isGone.current || !answer) return;
    setIsMaking(false);
    if ("problem" in answer) setProblem(answer.problem);
    else window.location.assign(answer.address);
  };

  return (
    <div>
      <button
        type="button"
        aria-label={label}
        aria-disabled={isMaking}
        className="flex w-full items-center justify-between gap-4 rounded-lg border px-4 py-3.5 text-left text-sm outline-none hover:bg-accent focus-visible:ring-[3px] focus-visible:ring-ring/50 aria-disabled:hover:bg-transparent"
        onClick={() => isMaking || download()}
      >
        <span className="min-w-0 break-words font-medium">{children}</span>
        {isMaking ? (
          <Loader2Icon className="size-4 shrink-0 animate-spin text-primary" />
        ) : (
          <DownloadIcon className="size-4 shrink-0 text-primary" />
        )}
      </button>
      <p role="status" className="text-xs text-muted-foreground">
        {isMaking && (
          <span className="mt-1.5 block">
            The spreadsheet is being made. The download starts by itself.
          </span>
        )}
      </p>
      {problem && (
        <p
          role="alert"
          className="mt-1.5 text-xs text-red-700 dark:text-red-400"
        >
          {problem}
        </p>
      )}
    </div>
  );
}

/** Null once nobody waits for it any more. */
async function makeSpreadsheet(
  workflowId: string,
  month: string,
  isGone: () => boolean,
): Promise<{ address: string } | { problem: string } | null> {
  const asked = await askSpreadsheetAction(workflowId, month);
  if ("problem" in asked) return asked;
  const address = `/workflows/spreadsheets/${asked.id}`;
  while (!isGone()) {
    const answer = await fetch(address);
    if (!answer.ok) return { problem: FAILED };
    const { state, problem } = await answer.json();
    if (state === "made") return { address: `${address}/file` };
    if (state === "failed") return { problem: problem ?? FAILED };
    await new Promise((resolve) => setTimeout(resolve, LOOK_EVERY_MS));
  }
  return null;
}
