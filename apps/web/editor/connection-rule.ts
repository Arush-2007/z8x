import type { ReactFlowState } from "@xyflow/react";
import type { EditorContextValue } from "./editor-context";
import type { Join } from "./lib/auto-layout";
import { invalidConnectionReason } from "./lib/connection-validation";
import type { StepNode } from "./lib/draft";

/** Says why a line could never be followed, or null if it can be drawn. */
export const reasonAgainst = (
  join: Join,
  { nodeOf }: EditorContextValue,
  { nodeLookup, edges }: Pick<ReactFlowState<StepNode>, "nodeLookup" | "edges">,
): string | null =>
  invalidConnectionReason(
    join,
    (id) => {
      const node = nodeLookup.get(id);
      return Boolean(node && nodeOf(node.data)?.start);
    },
    edges,
  );
