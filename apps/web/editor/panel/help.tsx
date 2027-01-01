"use client";

import {
  type ReactNode,
  useId,
  useLayoutEffect,
  useRef,
  useState,
} from "react";
import { createPortal } from "react-dom";
import { SelectItem } from "../../components/ui/select";

/** Anchor beside the whole card when possible, even for the middle of a row. */
function Hint({ anchor, text }: { anchor: HTMLElement; text: string }) {
  const ref = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    const box = ref.current;
    if (!box) return;
    const position = () => {
      const rect = anchor.getBoundingClientRect();
      const card = (
        anchor.closest(".step-side,.step-frame,[data-slot=select-content]") ??
        anchor
      ).getBoundingClientRect();
      const width = box.offsetWidth;
      const height = box.offsetHeight;
      const left =
        card.left > width + 20
          ? card.left - width - 10
          : card.right + width + 20 < innerWidth
            ? card.right + 10
            : null;
      const y =
        left === null
          ? rect.top > height + 16
            ? rect.top - height - 6
            : rect.bottom + 6
          : rect.top;
      box.style.left =
        (left ?? Math.max(8, Math.min(innerWidth - width - 8, rect.left))) +
        "px";
      box.style.top = Math.max(8, Math.min(innerHeight - height - 8, y)) + "px";
    };
    position();
    window.addEventListener("resize", position);
    document.addEventListener("scroll", position, true);
    return () => {
      window.removeEventListener("resize", position);
      document.removeEventListener("scroll", position, true);
    };
  }, [anchor]);
  return createPortal(
    <div
      aria-hidden
      ref={ref}
      className="pointer-events-none fixed z-[75] w-[min(250px,90vw)] wrap-anywhere rounded-xl border bg-popover px-4 py-3 text-popover-foreground text-sm shadow-md"
    >
      {text}
    </div>,
    document.body,
  );
}

export function Help({
  text,
  id,
  children,
  className,
  alwaysFloat = false,
}: {
  text?: string;
  id: string;
  children: ReactNode;
  className?: string;
  alwaysFloat?: boolean;
}) {
  const [anchor, set] = useState<HTMLElement | null>(null);
  return (
    // biome-ignore lint/a11y/noStaticElementInteractions: listens to focus on the labelled controls inside
    <div
      className={className}
      onMouseEnter={(e) => set(e.currentTarget)}
      onMouseLeave={(e) => {
        if (!e.currentTarget.contains(document.activeElement)) set(null);
      }}
      onFocus={(e) => set(e.currentTarget)}
      onBlur={() => set(null)}
    >
      {children}
      {text ? (
        <>
          <p
            id={id}
            className={
              alwaysFloat
                ? "sr-only"
                : "step-help text-muted-foreground text-xs min-[500px]:sr-only"
            }
          >
            {text}
          </p>
          {anchor &&
          (alwaysFloat || matchMedia("(min-width:500px)").matches) ? (
            <Hint anchor={anchor} text={text} />
          ) : null}
        </>
      ) : null}
    </div>
  );
}

export function HelpOption({
  name,
  value,
  text,
}: {
  name: string;
  value: string;
  text?: string;
}) {
  const id = useId();
  const [anchor, set] = useState<HTMLElement | null>(null);
  return (
    <>
      <SelectItem
        value={value}
        aria-describedby={text ? id : undefined}
        onFocus={(e) => set(e.currentTarget)}
        onBlur={() => set(null)}
        onPointerEnter={(e) => set(e.currentTarget)}
        onPointerLeave={() => set(null)}
      >
        {name}
      </SelectItem>
      {text ? (
        <>
          <span className="sr-only" id={id}>
            {text}
          </span>
          {anchor ? <Hint anchor={anchor} text={text} /> : null}
        </>
      ) : null}
    </>
  );
}
