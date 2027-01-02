"use client";

import { useStore } from "@xyflow/react";
import { useCanvasActions } from "./canvas-actions";
import { useEditor } from "./editor-context";
import type { StepNode } from "./lib/draft";
import { earlierSteps } from "./lib/earlier-steps";
import { useValue } from "./lib/value";
import { StepPanel } from "./panel/step-panel";
import type { ReturnedLogin } from "./step-panel-props";

/** The settings panel, with what it has to know about the other steps. */
export function StepSettings({
  id,
  returned,
  onClose,
}: {
  id: string;
  returned: ReturnedLogin | null;
  onClose: () => void;
}) {
  const { session, nodeOf, workflowId } = useEditor();
  const { change } = useCanvasActions();
  const problems = useValue(session.check, (check) => check.problemsOf[id]);
  const data = useStore(
    ({ nodes }) =>
      nodes.find((node) => node.id === id)?.data as
        | StepNode["data"]
        | undefined,
  );
  const node = data && nodeOf(data);
  // Somebody undid the step, or its node no longer exists.
  if (!node) return null;
  const { draft } = session;
  return (
    <StepPanel
      step={{ id, ...data }}
      node={node}
      earlierSteps={earlierSteps(draft, id).flatMap((step) => {
        const earlier = nodeOf(step);
        return earlier ? [{ step, node: earlier }] : [];
      })}
      usedNames={draft.steps.flatMap((step) =>
        step.id === id ? [] : [step.name],
      )}
      problems={problems ?? NONE}
      workflowId={workflowId}
      onSave={(changed) => change(id, changed)}
      onClose={onClose}
      saveDraft={() => session.saver.flush()}
      returned={returned}
    />
  );
}

const NONE: never[] = [];
