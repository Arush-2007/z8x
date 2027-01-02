"use client";

import { CircleAlert, Info } from "lucide-react";
import {
  type ReactNode,
  useEffect,
  useId,
  useLayoutEffect,
  useReducer,
  useRef,
  useState,
  useSyncExternalStore,
} from "react";
import { createPortal } from "react-dom";
import { SelectItem } from "../../components/ui/select";
import { cn } from "../../lib/utils";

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
  problem,
  id,
  children,
  className,
}: {
  text?: string;
  /** What is wrong with the setting. It is shown instead of the help text. */
  problem?: string;
  id: string;
  children: ReactNode;
  className?: string;
}) {
  return (
    <div className={className} data-help={text} data-problem={problem}>
      {children}
      {text ? (
        <p id={id} className="sr-only">
          {text}
        </p>
      ) : null}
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

const around = (target: EventTarget | null, what: string) =>
  target instanceof Element ? target.closest<HTMLElement>(what) : null;
const PROBLEM = "[data-problem]";
const helpAround = (target: EventTarget | null) =>
  around(target, `[data-help], ${PROBLEM}`);

const SHOW = "show-problem";
/** Opens the pop-up with what is wrong with a field, until the person goes on. */
export const showProblem = (field: Element | null | undefined) =>
  field?.dispatchEvent(new CustomEvent(SHOW, { bubbles: true }));

const isBefore = (one: Node, other: Node) =>
  (one.compareDocumentPosition(other) & Node.DOCUMENT_POSITION_FOLLOWING) !== 0;

/**
 * Shows one text at a time: what is wrong with a field that `showProblem` named,
 * or else the help text of what the mouse is on, of what the keyboard went to or a
 * finger tapped. A field with a problem shows that in place of its help text. It
 * hides while the person types, because it may lie over other settings.
 */
export function HelpLayer() {
  const [pointed, setPointed] = useState<HTMLElement | null>(null);
  const [focused, setFocused] = useState<HTMLElement | null>(null);
  /** What nobody asked for, so it waits until the person goes on. */
  const [named, setNamed] = useState<HTMLElement | null>(null);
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
      setNamed(null);
    };
    const listeners = {
      pointerover: (event: PointerEvent) => {
        if (event.pointerType === "touch") return;
        const next = helpAround(event.target);
        setPointed(next);
        if (next?.dataset.problem) {
          setNamed((now) => (now === next ? now : null));
        }
      },
      pointerdown: (event: PointerEvent) => {
        isKeyboard = false;
        closing = event.pointerType === "touch" ? tapped.current : null;
        hide();
      },
      click: (event: MouseEvent) => {
        const button = around(event.target, "[data-help-button]");
        if (!button) return;
        const next = helpAround(button);
        setFocused(next === closing ? null : next);
      },
      keydown: () => {
        isKeyboard = true;
        setNamed(null);
      },
      focusin: (event: FocusEvent) => {
        const next = helpAround(event.target);
        setFocused(isKeyboard || next?.dataset.problem ? next : null);
        // What the mouse was on may have gone, such as an option of a list.
        setPointed((now) => (now?.isConnected ? now : null));
      },
      focusout: () => setFocused(null),
      input: hide,
      [SHOW]: (event: Event) => {
        const next = around(event.target, PROBLEM);
        // Of several at once, the first one.
        setNamed((now) =>
          next && now?.isConnected && now.dataset.problem && isBefore(now, next)
            ? now
            : next,
        );
      },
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

  const anchor = named ?? pointed ?? focused;
  // The text belongs to the page, which may change while it is shown.
  const [, lookAgain] = useReducer((count: number) => count + 1, 0);
  useEffect(() => {
    if (!anchor) return;
    const observer = new MutationObserver(lookAgain);
    observer.observe(document.body, {
      subtree: true,
      attributeFilter: ["data-help", "data-problem"],
    });
    return () => observer.disconnect();
  }, [anchor]);
  const problem = anchor?.dataset.problem;
  const text = problem ?? anchor?.dataset.help;
  if (!anchor?.isConnected || !text) return null;
  return (
    <Box
      key={text}
      anchor={anchor}
      text={text}
      isPointed={!problem && anchor === pointed}
      isProblem={problem !== undefined}
      isNews={anchor === named}
    />
  );
}

const GAP = 10;
const EDGE = 8;
/** In pixels. A narrow field at the right edge would leave too little. */
const LEAST_ROOM = 340;

/**
 * A help text stands beside the card that the setting is in, or else above the
 * setting. A problem stands right below its field, and is as wide as its text. It
 * wraps only at the right edge of the fields, so that one line covers no other field.
 */
function Box({
  anchor,
  text,
  isPointed,
  isProblem,
  isNews,
}: {
  anchor: HTMLElement;
  text: string;
  /** It waits a moment, because the mouse may only be passing. */
  isPointed: boolean;
  isProblem: boolean;
  /** Screen readers say it at once. They find all other texts at the setting. */
  isNews: boolean;
}) {
  const ref = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    const box = ref.current;
    if (!box) return;
    const place = () => {
      const at = anchor.getBoundingClientRect();
      const { left, right } = cardAround(anchor);
      if (isProblem) {
        const room = fieldsAround(anchor).right - at.left;
        box.style.maxWidth = `min(${Math.max(LEAST_ROOM, room)}px, 90vw)`;
      }
      const { offsetWidth: width, offsetHeight: height } = box;
      const needed = width + GAP + EDGE;
      const beside = isProblem
        ? null
        : left >= needed
          ? left - width - GAP
          : right + needed <= window.innerWidth
            ? right + GAP
            : null;
      const isBelow =
        isProblem && at.bottom + height + GAP + EDGE <= window.innerHeight;
      const y =
        beside !== null
          ? at.top
          : !isBelow && at.top >= height + GAP + EDGE
            ? at.top - height - GAP / 2
            : at.bottom + GAP / 2;
      box.style.left = `${within(beside ?? at.left, window.innerWidth - width)}px`;
      box.style.top = `${within(y, window.innerHeight - height)}px`;
    };
    // The panel scrolls, and moves aside when a card beside it opens or closes.
    let next = 0;
    const follow = () => {
      place();
      next = requestAnimationFrame(follow);
    };
    follow();
    return () => cancelAnimationFrame(next);
  }, [anchor, isProblem]);
  return createPortal(
    <div
      ref={ref}
      role={isNews ? "alert" : undefined}
      aria-hidden={isNews ? undefined : true}
      data-slot={isProblem ? "problem-box" : "help-box"}
      data-pointed={isPointed}
      className={cn(
        "wrap-anywhere pointer-events-none fixed z-[75] whitespace-pre-line border bg-popover text-popover-foreground text-sm shadow-md",
        isProblem
          ? "flex w-max gap-2 rounded-lg border-destructive px-3 py-2"
          : "w-[min(250px,90vw)] rounded-xl px-4 py-3",
      )}
    >
      {isProblem ? (
        <CircleAlert
          aria-hidden
          className="mt-0.5 size-4 shrink-0 text-destructive"
        />
      ) : null}
      {text}
    </div>,
    document.body,
  );
}

const within = (at: number, most: number) =>
  Math.max(EDGE, Math.min(most - EDGE, at));

/** The setting that all others around the field are in, such as a list of conditions. */
function fieldsAround(field: HTMLElement): DOMRect {
  let outer = field;
  for (
    let next: HTMLElement | null | undefined = field;
    next;
    next = next.parentElement?.closest<HTMLElement>(".setting")
  ) {
    outer = next;
  }
  return outer.getBoundingClientRect();
}

/** From its left end to its right end, with the card that is open beside it. */
function cardAround(anchor: HTMLElement): { left: number; right: number } {
  const card = anchor.closest(
    ".step-side, .step-frame, [data-slot=select-content]",
  );
  const { left, right } = (card ?? anchor).getBoundingClientRect();
  const sides = [...(card?.querySelectorAll(".step-side") ?? [])].map(
    (side) => side.getBoundingClientRect().right,
  );
  return { left, right: Math.max(right, ...sides) };
}
