"use client";

import { type ReactNode, useLayoutEffect, useRef, useState } from "react";
import { cn } from "../lib/utils";
import { later } from "./later";

const LongTextDialog = later(() =>
  import("./long-text-dialog").then((module) => module.LongTextDialog),
);

/**
 * Text in one line. If it does not fit, it ends in blue dots, and a click on them
 * opens a popup with all of it. No page cuts text in another way, except
 * the steps on the canvas. It takes the font of what is around it, and may stand
 * inside a link, but not in a button: put the button beside it, or into it.
 */
export function LongText({
  label,
  children,
  whole = children,
  className,
}: {
  /** What the text is, such as “Name”. It is the title of the popup. */
  label: string;
  children: ReactNode;
  /** What the popup shows, if the line shows it in another way. */
  whole?: ReactNode;
  className?: string;
}) {
  const line = useRef<HTMLSpanElement>(null);
  const dots = useRef<HTMLButtonElement>(null);
  const [isOpen, setIsOpen] = useState(false);

  // Also when only the text changes, because the line may keep its size then.
  // biome-ignore lint/correctness/useExhaustiveDependencies: see above
  useLayoutEffect(
    () => (line.current ? watch(line.current) : undefined),
    [children],
  );

  return (
    <>
      <span
        ref={line}
        className={cn("flex min-w-0 max-w-full items-start", className)}
      >
        {/* It breaks at any letter, and only its first line is seen. */}
        <span className="max-h-[1lh] min-w-0 overflow-clip whitespace-normal break-all">
          {children}
        </span>
        <button
          ref={dots}
          type="button"
          // Only `measure` shows them, before the browser draws the line.
          hidden
          aria-label={`Show full ${label.toLowerCase()}`}
          aria-haspopup="dialog"
          className="relative z-10 ml-0.5 shrink-0 cursor-pointer rounded-sm font-semibold text-primary outline-none before:absolute before:-inset-x-1.5 before:-inset-y-2 hover:underline focus-visible:ring-[3px] focus-visible:ring-ring/50"
          onPointerEnter={LongTextDialog.preload}
          onFocus={LongTextDialog.preload}
          onClick={(event) => {
            // Stops what is around it, such as a row that is a link.
            event.preventDefault();
            event.stopPropagation();
            setIsOpen(true);
          }}
        >
          <span className="text-[1.2em] leading-none">…</span>
        </button>
      </span>
      {isOpen && (
        <LongTextDialog
          title={label}
          button={dots.current}
          onClose={() => setIsOpen(false)}
          onFailed={() => setIsOpen(false)}
        >
          {whole}
        </LongTextDialog>
      )}
    </>
  );
}

/** One for the whole page, so that the browser lays a long list out once. */
let observer: ResizeObserver | undefined;

function watch(line: HTMLElement) {
  observer ??= new ResizeObserver((entries) =>
    measure(entries.map(({ target }) => target)),
  );
  // It also reports a line that it has just begun to watch.
  observer.observe(line);
  return () => observer?.unobserve(line);
}

/**
 * Shows the dots of the lines whose text does not fit without them. It reads and
 * writes in turns, because each change between two reads lays the page out again.
 */
function measure(lines: Element[]) {
  const all = lines.flatMap((line) => {
    const [text, dots] = line.children;
    return text instanceof HTMLElement && dots instanceof HTMLElement
      ? [{ text, dots }]
      : [];
  });
  for (const { dots } of all) dots.hidden = true;
  // Letters may reach a little out of a line, but not by half of it.
  const cut = all.filter(
    ({ text }) => text.scrollHeight > text.clientHeight * 1.5,
  );
  for (const { dots } of cut) dots.hidden = false;
  const gaps = cut.map(({ text }) => gapAfter(text));
  for (const [at, { dots }] of cut.entries())
    dots.style.left = `-${gaps[at]}px`;
}

/** What the last letter of the first line leaves free, so that dots stand close. */
function gapAfter(text: HTMLElement): number {
  const { left, right, bottom } = text.getBoundingClientRect();
  const range = document.createRange();
  const nodes = document.createTreeWalker(text, NodeFilter.SHOW_TEXT);
  let end = left;
  while (nodes.nextNode()) {
    range.selectNodeContents(nodes.currentNode);
    for (const letters of range.getClientRects()) {
      const middle = (letters.top + letters.bottom) / 2;
      if (middle < bottom) end = Math.max(end, letters.right);
    }
  }
  return Math.max(0, Math.floor(right - end));
}
