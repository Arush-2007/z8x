"use client";

import {
  type RefObject,
  useCallback,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
} from "react";
import { cn } from "../../../lib/utils";
import { splitReferences } from "./variable-field";

/**
 * Colours the references inside an input. A form control cannot colour a part of
 * its own text, so the text is drawn twice: the control keeps the caret and the
 * selection, with its own letters transparent, and this layer lies exactly on
 * top. Both need the same `className`, or the two drift apart.
 */

/**
 * For a control that can be coloured, also while it is not. Fading the colour in
 * or out would show the text twice, or not at all, for a moment.
 */
export const HIGHLIGHTABLE = "transition-[box-shadow,transform]";

/** For the control while the layer is there. The caret must stay visible. */
export const HIGHLIGHTED =
  "text-transparent caret-foreground selection:bg-primary/30 selection:text-transparent";

export function VariableHighlight({
  value,
  controlRef,
  isMultiline = false,
  className,
}: {
  value: string;
  controlRef: RefObject<HTMLInputElement | HTMLTextAreaElement | null>;
  /** Wraps like a textarea, instead of one line that scrolls. */
  isMultiline?: boolean;
  className?: string;
}) {
  const trackRef = useRef<HTMLDivElement>(null);
  const [offset, setOffset] = useState({ x: 0, y: 0 });

  /** The control can scroll without any event that a caller sees. */
  const follow = useCallback(() => {
    const control = controlRef.current;
    if (!control) return;
    const next = { x: -control.scrollLeft, y: -control.scrollTop };
    setOffset((now) =>
      Math.abs(now.x - next.x) < 0.5 && Math.abs(now.y - next.y) < 0.5
        ? now
        : next,
    );
  }, [controlRef]);

  // Before painting, so that a keystroke never shows the text out of place.
  // biome-ignore lint/correctness/useExhaustiveDependencies: a new text may scroll
  useLayoutEffect(follow, [follow, value]);

  useEffect(() => {
    const control = controlRef.current;
    const track = trackRef.current;
    if (!control || !track) return;
    control.addEventListener("scroll", follow, { passive: true });
    const observer = new ResizeObserver(follow);
    observer.observe(track);
    return () => {
      control.removeEventListener("scroll", follow);
      observer.disconnect();
    };
  }, [controlRef, follow]);

  return (
    <div
      aria-hidden
      className={cn(
        // In the same cell of a grid as the control. The transparent border
        // stands for the control's own.
        "pointer-events-none col-start-1 row-start-1 overflow-hidden border border-transparent px-3 text-base md:text-sm",
        isMultiline ? "py-2" : "flex h-full items-center py-1",
        className,
        "bg-transparent shadow-none",
      )}
    >
      {/* Cut off where the control cuts its own text: before the padding. */}
      <div
        ref={trackRef}
        className={cn("w-full overflow-hidden", isMultiline && "h-full")}
      >
        <div
          className={
            isMultiline
              ? "whitespace-pre-wrap break-words"
              : "w-max shrink-0 whitespace-pre"
          }
          style={{ transform: `translate(${offset.x}px, ${offset.y}px)` }}
        >
          {splitReferences(value).map(({ text, isReference }, index) => (
            <span
              // biome-ignore lint/suspicious/noArrayIndexKey: a part is only its place
              key={index}
              // Only colours. A bolder text would be wider than the control's.
              className={
                isReference
                  ? "rounded-[3px] bg-primary/10 text-primary"
                  : "text-foreground"
              }
            >
              {text}
            </span>
          ))}
        </div>
      </div>
    </div>
  );
}
