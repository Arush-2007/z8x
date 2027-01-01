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

type Side = {
  host: HTMLDivElement | null;
  onEscape: RefObject<(() => void) | null>;
};

export const SideContext = createContext<Side | null>(null);

/** A field in Options can open the picker in the same space. Keep its editor
 * mounted so that its selection and undo stack survive the trip. */
export function SidePanel({
  title,
  onBack,
  onClose,
  children,
  picker = false,
  typing = false,
}: {
  title: string;
  onBack?: () => void;
  onClose: () => void;
  children: ReactNode;
  picker?: boolean;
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
        aria-label={picker ? "Select field" : "Options"}
        className="step-side"
        data-picker={picker}
      >
        <div className="flex items-center gap-2 border-b px-4 py-3">
          {onBack ? (
            <Button
              type="button"
              variant="ghost"
              size="icon"
              aria-label="Back to the list of nodes"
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
            aria-label={picker ? "Close field selector" : "Close options"}
            onClick={onClose}
          >
            <X />
          </Button>
        </div>
        {children}
      </div>
    </>,
    host,
  );
}
