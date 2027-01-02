"use client";

import { ChevronLeftIcon, ChevronRightIcon } from "lucide-react";
import Link from "next/link";
import type { ReactNode } from "react";
import { LinkPending } from "../components/link-pending";
import { Button } from "../components/ui/button";
import { cn } from "../lib/utils";

/** A few choices side by side, each at an address of its own. */
export function Choices({
  label,
  choices,
}: {
  label: string;
  choices: { name: ReactNode; href: string; isChosen: boolean }[];
}) {
  return (
    <nav
      aria-label={label}
      className="flex rounded-lg border bg-muted/50 p-0.5"
    >
      {choices.map(({ name, href, isChosen }) => (
        <Link
          key={href}
          href={href}
          prefetch={false}
          scroll={false}
          aria-current={isChosen ? "true" : undefined}
          className={cn(
            "relative rounded-md px-3 py-1.5 text-xs outline-none focus-visible:ring-[3px] focus-visible:ring-ring/50",
            isChosen
              ? "bg-primary font-medium text-primary-foreground"
              : "text-muted-foreground hover:text-foreground",
          )}
        >
          {name}
          <LinkPending />
        </Link>
      ))}
    </nav>
  );
}

/** Below a list: which part of it this is, and the ways to the others. */
export function Pages({
  what,
  newer,
  older,
  children,
}: {
  /** Such as “runs”. */
  what: string;
  /** The addresses. Null where the list ends. */
  newer: string | null;
  older: string | null;
  children: ReactNode;
}) {
  return (
    <div className="flex items-center justify-between gap-3 border-t px-5 py-3">
      <p className="text-xs text-muted-foreground">{children}</p>
      <div className="flex gap-2">
        <PageButton name={`Newer ${what}`} href={newer}>
          <ChevronLeftIcon />
        </PageButton>
        <PageButton name={`Older ${what}`} href={older}>
          <ChevronRightIcon />
        </PageButton>
      </div>
    </div>
  );
}

function PageButton({
  name,
  href,
  children,
}: {
  name: string;
  href: string | null;
  children: ReactNode;
}) {
  return (
    <Button
      asChild={href !== null}
      disabled={href === null}
      variant="outline"
      size="icon"
      className="relative size-8"
      aria-label={name}
    >
      {href === null ? (
        children
      ) : (
        <Link href={href} prefetch={false} scroll={false}>
          {children}
          <LinkPending />
        </Link>
      )}
    </Button>
  );
}
