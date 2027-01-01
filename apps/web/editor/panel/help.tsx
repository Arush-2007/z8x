"use client";

import {
  type ReactNode,
  useEffect,
  useId,
  useLayoutEffect,
  useRef,
  useState,
} from "react";
import { createPortal } from "react-dom";
import { SelectItem } from "../../components/ui/select";
import { cn } from "../../lib/utils";

/** Below this width, help texts stand under their labels. See `panel.css`. */
const WIDE = "(min-width: 500px)";

/**
 * A setting with its help text. Screen readers find the text by its id. Others see
 * it in the box that `HelpLayer` draws, or under the label on a phone.
 */
export function Help({
  text,
  id,
  children,
  className,
  isAlwaysInBox = false,
}: {
  text?: string;
  id: string;
  children: ReactNode;
  className?: string;
  /** Also on a phone. */
  isAlwaysInBox?: boolean;
}) {
  if (!text) return <div className={className}>{children}</div>;
  return (
    <div
      className={className}
      data-help={text}
      data-help-in-box={isAlwaysInBox || undefined}
    >
      {children}
      <p
        id={id}
        className={cn(
          "step-help text-muted-foreground text-xs",
          isAlwaysInBox ? "sr-only" : "min-[500px]:sr-only",
        )}
      >
        {text}
      </p>
    </div>
  );
}

/** One option of a list, with the text that explains it. */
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
  return (
    <>
      <SelectItem
        value={value}
        aria-describedby={text ? id : undefined}
        data-help={text}
        data-help-in-box
      >
        {name}
      </SelectItem>
      {text ? (
        <span id={id} className="sr-only">
          {text}
        </span>
      ) : null}
    </>
  );
}

const helpAround = (target: EventTarget | null) =>
  target instanceof Element ? target.closest<HTMLElement>("[data-help]") : null;

/**
 * Shows one help text at a time: of what the mouse is on, or else of what the
 * keyboard went to. It hides while the person types, because without room beside
 * the panel it lies over other settings.
 */
export function HelpLayer() {
  const [pointed, setPointed] = useState<HTMLElement | null>(null);
  const [focused, setFocused] = useState<HTMLElement | null>(null);

  useEffect(() => {
    let isKeyboard = false;
    const hide = () => {
      setPointed(null);
      setFocused(null);
    };
    const listeners = {
      pointerover: (event: PointerEvent) => {
        if (event.pointerType !== "touch") setPointed(helpAround(event.target));
      },
      pointerdown: () => {
        isKeyboard = false;
        hide();
      },
      keydown: () => {
        isKeyboard = true;
      },
      focusin: (event: FocusEvent) => {
        const around = helpAround(event.target);
        const isButton =
          event.target instanceof Element &&
          event.target.matches("[data-help-button]");
        setFocused(isKeyboard || isButton ? around : null);
        // What the mouse was on may have gone, such as an option of a list.
        setPointed((now) => (now?.isConnected ? now : null));
      },
      focusout: () => setFocused(null),
      input: hide,
    };
    const all = Object.entries(listeners) as [string, EventListener][];
    for (const [type, listener] of all) {
      document.addEventListener(type, listener, true);
    }
    return () => {
      for (const [type, listener] of all) {
        document.removeEventListener(type, listener, true);
      }
    };
  }, []);

  const anchor = pointed ?? focused;
  const text = anchor?.dataset.help;
  if (!anchor?.isConnected || !text) return null;
  if (!("helpInBox" in anchor.dataset) && !matchMedia(WIDE).matches) {
    return null;
  }
  return <Box key={text} anchor={anchor} text={text} />;
}

const GAP = 10;
const EDGE = 8;

/** Stands beside the card that the setting is in, or else above the setting. */
function Box({ anchor, text }: { anchor: HTMLElement; text: string }) {
  const ref = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    const box = ref.current;
    if (!box) return;
    const place = () => {
      const at = anchor.getBoundingClientRect();
      const { left, right } = cardAround(anchor);
      const { offsetWidth: width, offsetHeight: height } = box;
      const needed = width + GAP + EDGE;
      const beside =
        left >= needed
          ? left - width - GAP
          : right + needed <= window.innerWidth
            ? right + GAP
            : null;
      const y =
        beside !== null
          ? at.top
          : at.top >= height + GAP + EDGE
            ? at.top - height - GAP / 2
            : at.bottom + GAP / 2;
      box.style.left = `${within(beside ?? at.left, window.innerWidth - width)}px`;
      box.style.top = `${within(y, window.innerHeight - height)}px`;
    };
    place();
    window.addEventListener("resize", place);
    document.addEventListener("scroll", place, true);
    return () => {
      window.removeEventListener("resize", place);
      document.removeEventListener("scroll", place, true);
    };
  }, [anchor]);
  return createPortal(
    <div
      ref={ref}
      aria-hidden
      data-slot="help-box"
      className="wrap-anywhere pointer-events-none fixed z-[75] w-[min(250px,90vw)] rounded-xl border bg-popover px-4 py-3 text-popover-foreground text-sm shadow-md"
    >
      {text}
    </div>,
    document.body,
  );
}

const within = (at: number, most: number) =>
  Math.max(EDGE, Math.min(most - EDGE, at));

/** From its left end to its right end, with the card that is open beside it. */
function cardAround(anchor: HTMLElement): { left: number; right: number } {
  const card = anchor.closest(
    ".step-side, .step-frame, .column-frame, [data-slot=select-content]",
  );
  const { left, right } = (card ?? anchor).getBoundingClientRect();
  const sides = [...(card?.querySelectorAll(".step-side") ?? [])].map(
    (side) => side.getBoundingClientRect().right,
  );
  return { left, right: Math.max(right, ...sides) };
}
