"use client";

import { useEffect } from "react";

/**
 * Put it in a page that links lead into the middle of, such as `#step-a`. The
 * browser goes to that part while `loading.tsx` still covers it, so it stays at the
 * top.
 */
export function GoToPart() {
  useEffect(() => {
    const part = partOf(window.location.hash);
    if (part) document.getElementById(part)?.scrollIntoView();
  }, []);
  return null;
}

function partOf(hash: string): string | null {
  try {
    return decodeURIComponent(hash.slice(1));
  } catch {
    // Somebody changed the address by hand.
    return null;
  }
}
