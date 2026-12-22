"use client";

import { type ReactNode, useState } from "react";
import { later } from "./later";

const AnchoredTooltip = later(() =>
  import("./ui/anchored-tooltip").then((loaded) => loaded.AnchoredTooltip),
);

/**
 * A tooltip that is loaded when it is first shown. Put `hintProps` on what the
 * person points at, and `hint` beside it, both in an element with `relative`.
 */
export function useHint(
  text: ReactNode,
  options: { side?: "top" | "right" | "bottom" | "left" } = {},
) {
  const [isShown, setIsShown] = useState(false);
  const show = () => setIsShown(true);
  const hide = () => setIsShown(false);
  return {
    hintProps: {
      onPointerEnter: show,
      onPointerLeave: hide,
      onFocus: show,
      onBlur: hide,
    },
    hint:
      isShown && text ? (
        <AnchoredTooltip {...options}>{text}</AnchoredTooltip>
      ) : null,
  };
}
