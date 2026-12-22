import { useStore } from "@xyflow/react";
import { toast } from "../components/toast";
import { useChange } from "../lib/use-change";
import { publishAction } from "./actions";
import { useEditor } from "./editor-context";
import type { StepNode } from "./lib/draft";

const NO_TRIGGER =
  "Add a trigger first. Without one, nothing would ever start this workflow.";

/**
 * Publishes what the canvas shows, and shows the problems if it cannot. While
 * `whyNot` has a text, do not offer it, and say why.
 */
export function usePublish() {
  const { session, nodeOf } = useEditor();
  const hasTrigger = useStore(({ nodes }) =>
    nodes.some(({ data }) => nodeOf(data as StepNode["data"])?.start),
  );
  const { isPending, run } = useChange();
  const publish = ({
    onPublished,
    onRefused,
  }: {
    onPublished?: () => void;
    onRefused?: () => void;
  } = {}) =>
    run(
      () =>
        session.publish((revision) =>
          publishAction(session.workflowId, revision),
        ),
      (answer) => {
        if ("problems" in answer) {
          session.refusal.set({
            title: "This workflow cannot be published yet",
            problems: answer.problems,
          });
        }
        if (answer.result !== "published") {
          onRefused?.();
          return;
        }
        session.refusal.set(null);
        toast.success(`Workflow "${session.name.get()}" published`);
        onPublished?.();
      },
    );
  return {
    isPublishing: isPending,
    publish,
    whyNot: hasTrigger ? null : NO_TRIGGER,
  };
}
