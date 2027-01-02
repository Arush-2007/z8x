import { toast } from "../components/toast";
import { type CanvasActions, ONE_MANUAL_TRIGGER } from "./canvas-actions";
import type { EditorContextValue } from "./editor-context";
import { paste } from "./lib/copy-steps";

/** Adds copied steps near the pointer, or else beside what was copied. */
export function pasteSteps(
  { session, nodeOf }: EditorContextValue,
  { shown, show }: CanvasActions,
  text: string,
  pointer: { x: number; y: number } | null,
): void {
  const { next, isSecondManual } = paste(text, pointer, shown(), {
    nodeOf,
    usedNames: session.usedNames,
  });
  if (isSecondManual) {
    toast.error(ONE_MANUAL_TRIGGER, { id: "manual-trigger" });
  }
  if (!next) return;
  session.setBranches(next.branches);
  show(next);
}
