import { toast } from "../components/toast";
import { useCanvasActions } from "./canvas-actions";
import { useEditor } from "./editor-context";

/** Tells what was just done to the canvas, with a button that takes it back. */
export function useOfferUndo() {
  const { session } = useEditor();
  const { undo } = useCanvasActions();
  return (text: string) => {
    session.readCanvas();
    const { draft } = session;
    toast.success(text, {
      id: "step-added",
      action: {
        label: "Undo",
        onClick: () => {
          if (session.draft === draft) undo();
          else toast.info("You have changed more since then. Use Undo below.");
        },
      },
    });
  };
}
