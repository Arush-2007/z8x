import { toast } from "../components/toast";
import type { CanvasActions } from "./canvas-actions";
import type { EditorContextValue } from "./editor-context";
import { kindOf } from "./lib/kind";
import { tidyNodes } from "./lib/tidy";

/** Puts every step in its tidy place, in the shape of the canvas. */
export function tidySteps(
  { nodeOf, boxView }: EditorContextValue,
  { shown, show, waysFrom, fit }: CanvasActions,
  canvas: Element | null,
): void {
  const { width = 0, height = 0 } = canvas?.getBoundingClientRect() ?? {};
  const { nodes, edges } = shown();
  const next = tidyNodes(
    { nodes, edges },
    {
      waysFrom,
      kindOf: ({ data }) => {
        const node = nodeOf(data);
        return node ? kindOf(node, data.settings) : data.type;
      },
      canvas: { width, height },
      boxes: boxView.get()?.boxes,
    },
  );
  if (!next) {
    toast.info("Layout is already tidy");
    return;
  }
  show({ nodes: next, edges });
  fit();
}
