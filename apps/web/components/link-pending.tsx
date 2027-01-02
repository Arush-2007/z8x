"use client";

import { useLinkStatus } from "next/link";

/** Put it in a link that has `relative`. It shows while the link is opening. */
export function LinkPending() {
  const { pending } = useLinkStatus();
  return pending ? (
    <span
      aria-hidden="true"
      className="absolute inset-0 animate-pulse rounded-[inherit] bg-primary/20"
    />
  ) : null;
}
