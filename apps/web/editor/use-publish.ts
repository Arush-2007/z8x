import { toast } from "../components/toast";
import { useChange } from "../lib/use-change";
import { publishAction } from "./actions";
import { useEditor } from "./editor-context";

/** Publishes what the canvas shows, and shows the problems if it cannot. */
export function usePublish() {
  const { session } = useEditor();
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
  return { isPublishing: isPending, publish };
}
