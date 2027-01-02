"use client";

import { XIcon } from "lucide-react";
import { type RefObject, useEffect, useLayoutEffect, useRef } from "react";
import { useCanvasActions } from "./canvas-actions";
import type { InsertAt } from "./editor-context";
import { StepList } from "./step-list";
import { useEscape } from "./use-escape";

/** Between the “+” and the menu, and between the menu and the edge. */
const GAP = 10;

/** A small list of steps beside a “+”, for exactly that place. */
export function InsertMenu({
  at,
  canvas,
  onClose,
}: {
  at: InsertAt;
  canvas: RefObject<HTMLDivElement | null>;
  onClose: () => void;
}) {
  const { addAt } = useCanvasActions();
  const box = useRef<HTMLElement>(null);
  useEscape(onClose);

  useLayoutEffect(() => {
    const area = canvas.current?.getBoundingClientRect();
    const menu = box.current;
    if (!area || !menu) return;
    const { offsetWidth: width, offsetHeight: height } = menu;
    const left = at.x - area.left - width / 2;
    const below = at.y - area.top + GAP;
    const fits = below + height + GAP <= area.height;
    menu.style.left = `${Math.max(GAP, Math.min(left, area.width - width - GAP))}px`;
    menu.style.top = `${fits ? below : Math.max(GAP, area.height - height - GAP)}px`;
  }, [at, canvas]);

  useEffect(() => {
    const press = (event: PointerEvent) => {
      if (!box.current?.contains(event.target as Node)) onClose();
    };
    window.addEventListener("pointerdown", press, true);
    return () => window.removeEventListener("pointerdown", press, true);
  }, [onClose]);

  return (
    <section
      ref={box}
      role="dialog"
      data-state="open"
      aria-label="Insert step"
      className="floating-bar insert-menu nopan nodrag nowheel"
    >
      <header>
        <h2>Insert step</h2>
        <button
          type="button"
          className="bar-button"
          aria-label="Close"
          onClick={onClose}
        >
          <XIcon />
        </button>
      </header>
      <StepList
        onPick={(step) => {
          onClose();
          addAt(at, step);
        }}
      />
    </section>
  );
}
