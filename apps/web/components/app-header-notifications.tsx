"use client";

import type { Notice } from "@z8x/adapters/postgres";
import { BellIcon } from "lucide-react";
import { type ComponentType, useEffect, useState } from "react";
import type { NoticesProps } from "./notices-popover";

const SEEN_KEY = "notices_seen";
const EVERY_MS = 60_000;

const bell = (hasNew: boolean) => (
  <>
    <BellIcon className="size-4" />
    {hasNew && (
      <span className="absolute right-1 top-1 size-2 rounded-full bg-destructive" />
    )}
  </>
);

const buttonProps = {
  type: "button",
  "aria-label": "Notifications",
  className:
    "relative inline-flex size-10 items-center justify-center rounded-full border border-border/80 bg-card text-muted-foreground transition-all duration-200 hover:-translate-y-0.5 hover:bg-accent hover:text-foreground hover:shadow-sm",
} as const;

/**
 * The bell. It asks for news every minute while the tab is in view, and has a red
 * dot while one of them was not seen yet. The list itself loads on first use.
 */
export function AppHeaderNotifications() {
  const [notices, setNotices] = useState<Notice[] | null>(null);
  const [seen, setSeen] = useState<Set<string>>(new Set());
  const [Popover, setPopover] = useState<ComponentType<NoticesProps>>();
  const [isOpen, setIsOpen] = useState(false);

  useEffect(() => {
    setSeen(readSeen());
    const load = async () => {
      if (document.hidden) return;
      try {
        const answer = await fetch("/notices");
        if (answer.ok) setNotices(await answer.json());
      } catch {
        // The next minute may be better.
      }
    };
    load();
    const timer = setInterval(load, EVERY_MS);
    return () => clearInterval(timer);
  }, []);

  const loadPopover = async () => {
    const { NoticesPopover } = await import("./notices-popover");
    setPopover(() => NoticesPopover);
  };
  const change = (open: boolean) => {
    setIsOpen(open);
    if (!open || !notices) return;
    // Only what is there now, so this never grows.
    const ids = notices.map(({ id }) => id);
    localStorage.setItem(SEEN_KEY, JSON.stringify(ids));
    setSeen(new Set(ids));
  };

  const content = bell((notices ?? []).some(({ id }) => !seen.has(id)));
  if (!Popover) {
    return (
      <button
        {...buttonProps}
        aria-haspopup="dialog"
        aria-expanded={false}
        onPointerEnter={loadPopover}
        onFocus={loadPopover}
        onClick={() => {
          change(true);
          loadPopover();
        }}
      >
        {content}
      </button>
    );
  }
  return (
    <Popover notices={notices} isOpen={isOpen} onOpenChange={change}>
      <button {...buttonProps}>{content}</button>
    </Popover>
  );
}

function readSeen(): Set<string> {
  try {
    return new Set(JSON.parse(localStorage.getItem(SEEN_KEY) ?? "[]"));
  } catch {
    return new Set();
  }
}
