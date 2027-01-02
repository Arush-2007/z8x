"use client";

import { ChevronRightIcon, TriangleAlertIcon, XIcon } from "lucide-react";
import { useCanvasActions } from "./canvas-actions";
import { useEditor } from "./editor-context";
import { stopsRunning } from "./lib/shown-check";
import { shownName } from "./lib/shown-name";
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
      className="floating-bar problem-list nowheel"
    >
      <header>
        <h2>{refusal.title}</h2>
        <button
          type="button"
          aria-label="Close"
          className="bar-button"
          onClick={() => session.refusal.set(null)}
        >
          <XIcon />
        </button>
      </header>
      <ul className="themed-scrollbar">
        {refusal.problems.filter(stopsRunning).map((problem) => {
          const { stepId, setting, message } = problem;
          const text = (
            <>
              <TriangleAlertIcon className="problem-icon" />
              <Message text={message} />
            </>
          );
          return (
            <li key={`${stepId} ${setting} ${message}`}>
              {stepId === null ? (
                <p className="problem-row">{text}</p>
              ) : (
                <button
                  type="button"
                  className="problem-row"
                  onClick={() => select(stepId)}
                >
                  {text}
                  <ChevronRightIcon />
                </button>
              )}
            </li>
          );
        })}
      </ul>
    </section>
  );
}

/** Where the problem is stands in the first line, and what it is below it. */
function Message({ text }: { text: string }) {
  const [where = "", what = ""] = text
    .replace(/“[^”]*”/, shownName)
    .split(/(?<=[:.]) (.*)/s);
  return (
    <span>
      <strong>{where} </strong>
      {what}
    </span>
  );
}
