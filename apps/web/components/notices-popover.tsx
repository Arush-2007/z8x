"use client";

import type { Notice } from "@z8x/adapters/postgres";
import Link from "next/link";
import type { ReactNode } from "react";
import { Popover, PopoverContent, PopoverTrigger } from "./ui/popover";

export interface NoticesProps {
  /** Null before the first answer. */
  notices: Notice[] | null;
  isOpen: boolean;
  onOpenChange: (open: boolean) => void;
  /** The bell. */
  children: ReactNode;
}

export function NoticesPopover({
  notices,
  isOpen,
  onOpenChange,
  children,
}: NoticesProps) {
  return (
    <Popover open={isOpen} onOpenChange={onOpenChange}>
      <PopoverTrigger asChild>{children}</PopoverTrigger>
      <PopoverContent align="end" className="w-80 p-0">
        <div className="border-b p-3">
          <p className="text-sm font-medium">Needs attention</p>
        </div>
        {!notices || notices.length === 0 ? (
          <div className="p-6 text-center text-sm text-muted-foreground">
            {notices ? "Nothing needs your attention" : "Loading…"}
          </div>
        ) : (
          <div className="max-h-96 divide-y overflow-y-auto">
            {notices.map((notice) => {
              const { href, title, text, isError } = wordsOf(notice);
              return (
                <Link
                  key={notice.id}
                  href={href}
                  prefetch={false}
                  onClick={() => onOpenChange(false)}
                  className="flex flex-col gap-1 p-3 transition-colors hover:bg-muted"
                >
                  <span className="text-sm font-medium">{title}</span>
                  {notice.at && (
                    <span className="text-xs text-muted-foreground">
                      {new Date(notice.at).toLocaleString()}
                    </span>
                  )}
                  <span
                    className={
                      isError
                        ? "truncate text-xs text-destructive"
                        : "text-xs text-muted-foreground"
                    }
                  >
                    {text}
                  </span>
                </Link>
              );
            })}
          </div>
        )}
      </PopoverContent>
    </Popover>
  );
}

function wordsOf(notice: Notice): {
  href: string;
  title: string;
  text: string;
  /** Shown in one line, because the page behind it has all of it. */
  isError?: boolean;
} {
  switch (notice.kind) {
    case "run-failed":
      return {
        href: `/executions/${notice.runId}`,
        title: notice.workflowName,
        text: notice.error ?? "This run failed.",
        isError: true,
      };
    case "run-paused":
      return {
        href: `/executions/${notice.runId}`,
        title: `${notice.workflowName} waits for you`,
        text: notice.error ?? "This run is paused.",
        isError: true,
      };
    case "workflow-paused":
      return {
        href: `/workflows/${notice.workflowId}`,
        title: `${notice.workflowName} is paused`,
        text: "It paused itself after ten failures in a row. Its new runs wait until someone resumes it.",
      };
    case "check-failed":
      return {
        href: `/workflows/${notice.workflowId}`,
        title: `${notice.workflowName} cannot see new changes`,
        text: notice.error ?? "What it watches cannot be read.",
        isError: true,
      };
    case "limit-reached":
      return {
        href: "/executions",
        title: "This month's runs are used up",
        text: `All ${notice.runsPerMonth.toLocaleString("en")} runs of this month are used. No new run starts before next month.`,
      };
  }
}
