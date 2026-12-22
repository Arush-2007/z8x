"use client";

import { cn } from "../lib/utils";
import { useEditor } from "./editor-context";

/** The icon of a node. Keep its name beside it, because this is only a picture. */
export function StepIcon({
  node,
  className,
}: {
  node: { type: string; version: number };
  /** The size and the colour, such as `size-4 text-muted-foreground`. */
  className?: string;
}) {
  const { iconOf } = useEditor();
  return (
    <span aria-hidden className={cn("block size-4 shrink-0", className)}>
      {iconOf(node)}
    </span>
  );
}
