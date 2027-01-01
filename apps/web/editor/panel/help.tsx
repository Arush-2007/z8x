"use client";

import { Info } from "lucide-react";
import {
  type ReactNode,
  useEffect,
  useId,
  useLayoutEffect,
  useRef,
  useState,
  useSyncExternalStore,
} from "react";
import { createPortal } from "react-dom";
import { SelectItem } from "../../components/ui/select";

/** A finger cannot stay over a setting, so each help text has a button there. */
const TOUCH = "(hover: none)";

const useIsTouch = () =>
  useSyncExternalStore(
    (onChange) => {
      const touch = matchMedia(TOUCH);
      touch.addEventListener("change", onChange);
      return () => touch.removeEventListener("change", onChange);
    },
    () => matchMedia(TOUCH).matches,
    () => false,
  );

/**
 * A setting with its help text. Screen readers find the text by its id. Others see
 * it only in the box that `HelpLayer` draws, and never in the panel itself.
 */
export function Help({
  text,
  id,
  children,
  className,
}: {
  text?: string;
  id: string;
  children: ReactNode;
  className?: string;
}) {
  if (!text) return <div className={className}>{children}</div>;
  return (
    <div className={className} data-help={text}>
      {children}
      <p id={id} className="sr-only">
        {text}
      </p>
    </div>
  );
}

/** Opens a help text with a tap. Where there is a mouse, nothing is drawn. */
export function HelpButton({
  name,
  text,
  title,
}: {
  /** What it explains. */
  name: string;
  text?: string;
  /** Shown before the button, for a setting without a label. */
  title?: string;
}) {
  const isTouch = useIsTouch();
  if (!isTouch || !text) return null;
  return (
    <>
      {title ? (
        <span aria-hidden className="text-[13px] text-muted-foreground">
          {title}
        </span>
      ) : null}
      <button
        type="button"
        data-help={text}
        data-help-button
        aria-label={`About ${name}`}
        aria-description={text}
        className="-my-1.5 grid size-8 shrink-0 place-items-center rounded text-muted-foreground"
      >
        <Info className="size-4" />
      </button>
    </>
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
 * keyboard went to or a finger tapped. It hides while the person types, because without room beside
 * the panel it lies over other settings.
 */
export function HelpLayer() {
  const [pointed, setPointed] = useState<HTMLElement | null>(null);
  const [focused, setFocused] = useState<HTMLElement | null>(null);
  const tapped = useRef<HTMLElement | null>(null);
  useEffect(() => {
    tapped.current = focused;
  });

  useEffect(() => {
    let isKeyboard = false;
    /** The button whose text a tap is about to hide. */
    let closing: Element | null = null;
    const hide = () => {
      setPointed(null);
      setFocused(null);
    };
    const listeners = {
      pointerover: (event: PointerEvent) => {
        if (event.pointerType !== "touch") setPointed(helpAround(event.target));
      },
      pointerdown: (event: PointerEvent) => {
        isKeyboard = false;
        closing = event.pointerType === "touch" ? tapped.current : null;
        hide();
      },
      click: (event: MouseEvent) => {
        const button =
          event.target instanceof Element &&
          event.target.closest("[data-help-button]");
        if (!button) return;
        const around = helpAround(button);
        setFocused(around === closing ? null : around);
      },
      keydown: () => {
        isKeyboard = true;
      },
      focusin: (event: FocusEvent) => {
        setFocused(isKeyboard ? helpAround(event.target) : null);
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
  return (
    <Box
      key={text}
      anchor={anchor}
      text={text}
      isPointed={anchor === pointed}
    />
  );
}

const GAP = 10;
const EDGE = 8;

/** Stands beside the card that the setting is in, or else above the setting. */
function Box({
  anchor,
  text,
  isPointed,
}: {
  anchor: HTMLElement;
  text: string;
  /** It waits a moment, because the mouse may only be passing. */
  isPointed: boolean;
}) {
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
      data-pointed={isPointed}
      className="wrap-anywhere pointer-events-none fixed whitespace-pre-line z-[75] w-[min(250px,90vw)] rounded-xl border bg-popover px-4 py-3 text-popover-foreground text-sm shadow-md"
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
