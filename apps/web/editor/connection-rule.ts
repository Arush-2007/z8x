import { useStoreApi } from "@xyflow/react";
import { useCallback } from "react";
import { useEditor } from "./editor-context";
import type { Join } from "./lib/auto-layout";
import { invalidConnectionReason } from "./lib/connection-validation";
import type { StepNode } from "./lib/draft";

/** Says why a line could never be followed, or null if it can be drawn. */
export function useConnectionRule() {
  const { nodeOf } = useEditor();
  const store = useStoreApi<StepNode>();
  return useCallback(
    (join: Join) => {
      const { nodeLookup, edges } = store.getState();
      return invalidConnectionReason(
        join,
        (id) => {
          const node = nodeLookup.get(id);
          return Boolean(node && nodeOf(node.data)?.start);
        },
        edges,
      );
    },
    [nodeOf, store],
  );
}
