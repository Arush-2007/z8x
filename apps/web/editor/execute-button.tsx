"use client";

import { FlaskConicalIcon } from "lucide-react";
import { toast } from "../components/toast";
import { Button } from "../components/ui/button";
import { useHint } from "../components/use-hint";
import { useChange } from "../lib/use-change";
import { testRunAction } from "./actions";
import { useEditor } from "./editor-context";
import { stopsRunning } from "./lib/shown-check";
import { useValue } from "./lib/value";

/** More would not fit beside the button. */
const MOST_LISTED = 6;

/** Runs the draft as it is on the canvas, without publishing it. */
export function ExecuteButton() {
  const { session, workflowId } = useEditor();
  const { problems, needsEvent } = useValue(session.check);
  const { isPending, run } = useChange();
  const stopping = problems.filter(stopsRunning);
  const isBlocked = stopping.length > 0;
  const { hint, hintProps } = useHint(
    isBlocked && (
      <>
        <p className="font-medium">Finish configuring before running:</p>
        <ul className="mt-1 list-disc pl-4 text-left">
          {[...new Set(stopping.map(({ message }) => message))]
            .slice(0, MOST_LISTED)
            .map((message) => (
              <li key={message}>{message}</li>
            ))}
          {stopping.length > MOST_LISTED && (
            <li>{stopping.length - MOST_LISTED} more</li>
          )}
        </ul>
      </>
    ),
  );

  if (needsEvent) {
    return (
      <p className="max-w-xl px-4 py-1.5 text-center text-xs text-muted-foreground">
        “{needsEvent.step}” uses data from “{needsEvent.trigger}”, which a
        manual trigger does not have. To try this workflow, take away the manual
        trigger, publish it and send a real event, or run an earlier run again
        in Executions.
      </p>
    );
  }

  const execute = () =>
    run(
      () =>
        session.whenSaved((revision) => testRunAction(workflowId, revision)),
      (answer) => {
        if ("problems" in answer) {
          session.refusal.set({
            title: "This workflow cannot run yet",
            problems: answer.problems,
          });
        }
        if (answer.result !== "started") return;
        session.refusal.set(null);
        toast.success(`Workflow "${session.name.get()}" executed`);
      },
    );

  return (
    // A disabled button gets no pointer, so the hint belongs to what is around it.
    <span className="relative inline-flex" {...hintProps}>
      <Button size="lg" onClick={execute} disabled={isPending || isBlocked}>
        <FlaskConicalIcon className="size-4" />
        Execute workflow
      </Button>
      {hint}
    </span>
  );
}
