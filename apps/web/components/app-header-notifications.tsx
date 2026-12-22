"use client";

import type { Notice } from "@z8x/adapters/postgres";
import { BellIcon } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { later } from "./later";

const NoticesPopover = later(() =>
  import("./notices-popover").then((loaded) => loaded.NoticesPopover),
);

const SEEN_KEY = "notices_seen";
const EVERY_MS = 60_000;

/**
 * The bell. It asks for news every minute while the tab is in view, and has a red
 * dot while one of them was not seen yet. The list itself loads on first use.
 */
export function AppHeaderNotifications() {
  const button = useRef<HTMLButtonElement>(null);
  const [notices, setNotices] = useState<Notice[] | null>(null);
  const [seen, setSeen] = useState<Set<string>>(new Set());
  const [isOpen, setIsOpen] = useState(false);
  const [wasOpened, setWasOpened] = useState(false);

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

  const toggle = () => {
    setWasOpened(true);
    setIsOpen(!isOpen);
    if (isOpen || !notices) return;
    // Only what is there now, so this never grows.
    const ids = notices.map(({ id }) => id);
    localStorage.setItem(SEEN_KEY, JSON.stringify(ids));
    setSeen(new Set(ids));
  };
  const close = () => setIsOpen(false);

  return (
    <div className="relative">
      <button
        ref={button}
        type="button"
        aria-label="Notifications"
        aria-haspopup="dialog"
        aria-expanded={isOpen}
        onPointerEnter={NoticesPopover.preload}
        onFocus={NoticesPopover.preload}
        onClick={toggle}
        className="relative inline-flex size-10 items-center justify-center rounded-full border border-border/80 bg-card text-muted-foreground transition-all duration-200 hover:-translate-y-0.5 hover:bg-accent hover:text-foreground hover:shadow-sm"
      >
        <BellIcon className="size-4" />
        {notices?.some(({ id }) => !seen.has(id)) && (
          <span className="absolute right-1 top-1 size-2 rounded-full bg-destructive" />
        )}
      </button>
      {wasOpened && (
        <NoticesPopover
          notices={notices}
          open={isOpen}
          onClose={close}
          onFailed={close}
          button={button.current}
        />
      )}
    </div>
  );
}

function readSeen(): Set<string> {
  try {
    return new Set(JSON.parse(localStorage.getItem(SEEN_KEY) ?? "[]"));
  } catch {
    return new Set();
  }
}
