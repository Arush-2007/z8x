import { useStoreApi } from "@xyflow/react";
import { useLayoutEffect, useRef } from "react";

/** What a name is at least on the screen, and what it is at 100%. */
const SMALLEST = 10 / 13;
/**
 * Texts do not get too small to read when the canvas is made smaller. They are
 * changed without a redraw, and each by itself: a variable on the canvas would make
 * the browser style everything again. `resize` must stay the same function.
 */
export function useTextScale(
  most: number,
  resize: (style: CSSStyleDeclaration, scale: number) => void,
) {
  const element = useRef<HTMLDivElement>(null);
  const store = useStoreApi();
  useLayoutEffect(() => {
    let last = 1;
    const follow = () => {
      const wanted = SMALLEST / store.getState().transform[2];
      const scale = Math.min(most, Math.max(1, Math.ceil(wanted * 20) / 20));
      const style = element.current?.style;
      if (scale === last || !style) return;
      last = scale;
      resize(style, scale);
    };
    follow();
    return store.subscribe(follow);
  }, [store, most, resize]);
  return element;
}
