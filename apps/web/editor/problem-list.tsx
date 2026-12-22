"use client";

import { TriangleAlertIcon, XIcon } from "lucide-react";
import { useCanvasActions } from "./canvas-actions";
import { useEditor } from "./editor-context";
import { stopsRunning } from "./lib/shown-check";
import { useValue } from "./lib/value";

/** Why publishing or starting was refused. Clicking a problem selects its step. */
export function ProblemList() {
  const { session } = useEditor();
  const refusal = useValue(session.refusal);
  const { select } = useCanvasActions();
  if (!refusal) return null;
  return (
    <section
      aria-label={refusal.title}
      className="nowheel flex max-h-80 w-80 flex-col rounded-xl border-2 border-primary bg-card text-sm shadow-sm"
    >
      <div className="flex items-start gap-2 p-3 pb-2">
        <h2 className="flex-1 font-medium">{refusal.title}</h2>
        <button
          type="button"
          aria-label="Close"
          className="text-muted-foreground hover:text-foreground"
          onClick={() => session.refusal.set(null)}
        >
          <XIcon className="size-4" />
        </button>
      </div>
      <ul className="themed-scrollbar min-h-0 overflow-y-auto px-1.5 pb-1.5">
        {refusal.problems.filter(stopsRunning).map((problem) => {
          const { stepId, setting, message } = problem;
          const text = (
            <>
              <TriangleAlertIcon className="mt-0.5 size-3.5 shrink-0 fill-amber-400 text-amber-950" />
              <span className="min-w-0 break-words">{message}</span>
            </>
          );
          const look = "flex w-full gap-2 rounded-lg px-1.5 py-1.5 text-left";
          return (
            <li key={`${stepId} ${setting} ${message}`} className="text-xs">
              {stepId === null ? (
                <p className={look}>{text}</p>
              ) : (
                <button
                  type="button"
                  className={`${look} hover:bg-accent`}
                  onClick={() => select(stepId)}
                >
                  {text}
                </button>
              )}
            </li>
          );
        })}
      </ul>
    </section>
  );
}
