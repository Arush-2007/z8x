"use client";

import type { ComponentProps } from "react";
import { Tooltip, TooltipContent, TooltipTrigger } from "./tooltip";

/** The part of `useHint` that is loaded later. */
export function AnchoredTooltip(props: ComponentProps<typeof TooltipContent>) {
  return (
    <Tooltip open>
      <TooltipTrigger asChild>
        <span
          aria-hidden
          className="pointer-events-none absolute inset-0"
          tabIndex={-1}
        />
      </TooltipTrigger>
      <TooltipContent {...props} />
    </Tooltip>
  );
}
