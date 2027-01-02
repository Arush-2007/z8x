"use client";

import { useReactFlow } from "@xyflow/react";
import { ChevronDownIcon, ChevronUpIcon } from "lucide-react";

/** Folds a list of paths to the size of a step, and opens it again. */
export function FoldButton({
  id,
  name,
  isFolded,
}: {
  id: string;
  name: string;
  isFolded: boolean;
}) {
  const { updateNodeData } = useReactFlow();
  const Icon = isFolded ? ChevronDownIcon : ChevronUpIcon;
  return (
    <button
      type="button"
      className="nodrag nopan step-fold"
      aria-expanded={!isFolded}
      aria-label={`${isFolded ? "Open" : "Fold"} ${name}`}
      title={isFolded ? "Show the paths" : "Fold the paths"}
      onDoubleClick={(event) => event.stopPropagation()}
      onClick={(event) => {
        event.stopPropagation();
        updateNodeData(id, { isFolded: isFolded ? undefined : true });
      }}
    >
      <Icon />
    </button>
  );
}
