"use client";

import { ChevronLeft, X } from "lucide-react";
import {
  createContext,
  type ReactNode,
  type RefObject,
  use,
  useEffect,
  useLayoutEffect,
  useRef,
} from "react";
import { createPortal } from "react-dom";
import { Button } from "../../components/ui/button";

interface Side {
  /** Where the cards beside the panel are drawn. */
  host: HTMLDivElement | null;
  /** What Escape does while “Select field” is open. */
  onEscape: RefObject<(() => void) | null>;
  /** The card that is open: `OPTIONS`, a `cardOf`, or the place of an item. */
  opened: string | null;
  /** Null closes it. */
  open: (card: string | null) => void;
}

export const SideContext = createContext<Side | null>(null);

export const useSide = (): Side => {
  const side = use(SideContext);
  if (!side) throw new Error("There is no panel around this");
  return side;
};

export const OPTIONS = "options";
/** The card that a line of Options opens. */
export const cardOf = (title: string): string => `${OPTIONS}: ${title}`;
/** The title of such a card, or null. */
export const titleOfCard = (opened: string | null): string | null =>
  opened?.startsWith(cardOf("")) ? opened.slice(cardOf("").length) : null;

/** What stays free above and below a long card. */
const EDGE = 16;

/**
 * A card beside the panel, such as “Options” or “Select field”. Only one shows at
 * a time. When a field in another card opens “Select field”, that card is only
 * hidden, so that the field keeps its caret and what can be undone.
 */
export function SidePanel({
  title,
  onBack,
  onClose,
  children,
  foot,
  picker = false,
  typing = false,
}: {
  title: string;
  onBack?: () => void;
  onClose: () => void;
  children: ReactNode;
  /** At its end, always in sight, such as “Done”. */
  foot?: ReactNode;
  /** It is “Select field”. */
  picker?: boolean;
  /** The person goes on typing in the field, so the focus stays there. */
  typing?: boolean;
}) {
  const side = use(SideContext);
  const card = useRef<HTMLDivElement>(null);
  const onEscape = side?.onEscape;
  const host = side?.host;
  useLayoutEffect(() => {
    if (!onEscape || !picker) return;
    onEscape.current = onBack ?? onClose;
    return () => {
      onEscape.current = null;
    };
  }, [onEscape, picker, onBack, onClose]);

  useLayoutEffect(() => {
    if (host && !typing) {
      const target = card.current?.querySelector<HTMLElement>(
        picker ? "input" : "[data-side-close]",
      );
      target?.focus({ preventScroll: true });
    }
  }, [host, typing, picker]);

  // A card that is longer than the panel begins higher, so that its end is in sight.
  useLayoutEffect(() => {
    const side = card.current;
    const panel = side?.offsetParent;
    if (!host || !side || !panel) return;
    const place = () => {
      const { top } = panel.getBoundingClientRect();
      const tooLong = top + side.offsetHeight + EDGE - window.innerHeight;
      side.style.top = `${-Math.max(0, Math.min(tooLong, top - EDGE))}px`;
    };
    const sizes = new ResizeObserver(place);
    sizes.observe(side);
    sizes.observe(panel);
    window.addEventListener("resize", place);
    return () => {
      sizes.disconnect();
      window.removeEventListener("resize", place);
    };
  }, [host]);

  // Where the card lies over the panel, Tab stays in it.
  useEffect(() => {
    if (!host) return;
    const contain = (event: KeyboardEvent) => {
      const panel = card.current;
      if (
        event.key !== "Tab" ||
        !panel ||
        !panel.offsetWidth ||
        !matchMedia("(max-width: 991px)").matches
      )
        return;
      const controls = Array.from(
        panel.querySelectorAll<HTMLElement>(
          'button:not([disabled]),input,textarea,[contenteditable=true],[tabindex="0"]',
        ),
      ).filter((el) => el.tabIndex >= 0 && el.offsetWidth);
      const edge = event.shiftKey ? controls[0] : controls.at(-1);
      if (
        document.activeElement === edge ||
        !panel.contains(document.activeElement)
      ) {
        event.preventDefault();
        (event.shiftKey ? controls.at(-1) : controls[0])?.focus();
      }
    };
    host
      .closest('[role="dialog"]')
      ?.addEventListener("keydown", contain as EventListener);
    return () =>
      host
        .closest('[role="dialog"]')
        ?.removeEventListener("keydown", contain as EventListener);
  }, [host]);

  if (!host) return null;
  return createPortal(
    <>
      <div
        className="side-shade"
        aria-hidden
        onPointerDown={(event) => {
          event.preventDefault();
          onClose();
        }}
      />
      <div
        ref={card}
        role="dialog"
        aria-label={picker ? "Select field" : title}
        className="step-side"
        data-picker={picker}
        data-card={onBack !== undefined}
      >
        <div className="flex items-center gap-2 border-b px-4 py-3">
          {onBack ? (
            <Button
              type="button"
              variant="ghost"
              size="icon"
              aria-label={
                picker ? "Back to the list of nodes" : "Back to Options"
              }
              onClick={onBack}
            >
              <ChevronLeft />
            </Button>
          ) : null}
          <h3 className="min-w-0 flex-1 wrap-anywhere font-semibold">
            {title}
          </h3>
          <Button
            data-side-close
            type="button"
            variant="ghost"
            size="icon"
            aria-label={
              picker ? "Close field selector" : `Close ${title.toLowerCase()}`
            }
            onClick={onClose}
          >
            <X />
          </Button>
        </div>
        {picker ? (
          children
        ) : (
          <div className="themed-scrollbar min-h-0 overflow-y-auto p-5">
            {children}
          </div>
        )}
        {foot ? (
          <div className="flex shrink-0 justify-end border-t px-5 py-3">
            {foot}
          </div>
        ) : null}
      </div>
    </>,
    host,
  );
}
