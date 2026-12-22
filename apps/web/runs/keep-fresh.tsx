"use client";

import { useRouter } from "next/navigation";
import { useEffect } from "react";

const EVERY_MS = 3_000;
/** A run that was just started somewhere else shows by itself in this time. */
const AFTER_OPENING_MS = 15_000;

/**
 * Reads the list again every few seconds while a run on it goes on, and for a
 * moment after the page is opened or comes back into view.
 */
export function KeepFresh({ isBusy }: { isBusy: boolean }) {
  const router = useRouter();
  useEffect(() => {
    let until = Date.now() + AFTER_OPENING_MS;
    const timer = setInterval(() => {
      if (document.hidden) return;
      if (isBusy || Date.now() < until) router.refresh();
    }, EVERY_MS);
    const comeBack = () => {
      until = Date.now() + AFTER_OPENING_MS;
    };
    document.addEventListener("visibilitychange", comeBack);
    return () => {
      clearInterval(timer);
      document.removeEventListener("visibilitychange", comeBack);
    };
  }, [isBusy, router]);
  return null;
}
