"use client";

import type { Notice } from "@z8x/adapters/postgres";
import Link from "next/link";
import { events } from "../runs/events/texts";
import { LongText } from "./long-text";
import { Popover, PopoverContent, PopoverTrigger } from "./ui/popover";
import type { MenuProps } from "./use-menu";

/** The list of the bell. Its button is drawn already and stays as it is. */
export function NoticesPopover({
  notices,
  open,
  onClose,
  button,
}: MenuProps & {
  /** Null before the first answer. */
  notices: Notice[] | null;
}) {
  return (
    <Popover open={open} onOpenChange={(next) => next || onClose()}>
      <PopoverTrigger asChild>
        <span aria-hidden className="pointer-events-none absolute inset-0" />
      </PopoverTrigger>
      <PopoverContent
        align="end"
        className="w-80 p-0"
        aria-label="Notifications"
        onInteractOutside={(event) => {
          // The button closes it itself.
          if (button?.contains(event.target as Node)) event.preventDefault();
        }}
        onCloseAutoFocus={(event) => {
          event.preventDefault();
          // Someone may be typing in the page by the time the list has faded away.
          if (document.activeElement === document.body) button?.focus();
        }}
      >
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
                  onClick={onClose}
                  className="flex flex-col gap-1 p-3 transition-colors hover:bg-muted"
                >
                  <span className="text-sm font-medium">{title}</span>
                  {notice.at && (
                    <span className="text-xs text-muted-foreground">
                      {new Date(notice.at).toLocaleString()}
                    </span>
                  )}
                  {isError ? (
                    <LongText
                      label="Error"
                      className="text-xs text-destructive"
                    >
                      {text}
                    </LongText>
                  ) : (
                    <span className="text-xs text-muted-foreground">
                      {text}
                    </span>
                  )}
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
    case "approval":
      return {
        href: `/approvals/${notice.approvalId}`,
        title: `${notice.workflowName} asks you`,
        text: notice.title,
      };
    case "workflow-paused":
      return {
        href: `/workflows/${notice.workflowId}`,
        title: `${notice.workflowName} is paused`,
        text: "It paused itself after ten failures in a row. Its runs wait until someone resumes it, and events that arrive are kept.",
      };
    case "check-failed":
      return {
        href: `/workflows/${notice.workflowId}`,
        title: `${notice.workflowName} cannot see new changes`,
        text: notice.error ?? "What it watches cannot be read.",
        isError: true,
      };
    case "check-problem":
      return {
        href: `/workflows/${notice.workflowId}`,
        title: `Something that ${notice.workflowName} watches needs correcting`,
        text: notice.error ?? "A part of it cannot be read.",
        isError: true,
      };
    case "events-kept": {
      const { count, isFull, workflowId } = notice;
      return {
        href: `/executions?status=kept&workflow=${workflowId}`,
        title: `${notice.workflowName}: ${events(count)} kept`,
        text: isFull
          ? "No more can be kept, so later ones can be lost. Run or discard some."
          : "They arrived while the workflow was stopped. Look at them, and run or discard them.",
      };
    }
    case "limit-reached":
      return {
        href: "/executions",
        title: "This month's runs are used up",
        text: `All ${notice.runsPerMonth.toLocaleString("en")} runs of this month are used. No new run starts before next month. Events that arrive are kept until then.`,
      };
  }
}
