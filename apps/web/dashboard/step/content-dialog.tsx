"use client";

import { monthName } from "@z8x/core/dates";
import { ChevronRightIcon, CopyIcon } from "lucide-react";
import { type ReactNode, useEffect, useState } from "react";
import { toast } from "../../components/toast";
import { Button } from "../../components/ui/button";
import {
  Dialog,
  DialogClose,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "../../components/ui/dialog";
import { cn } from "../../lib/utils";
import { inFull } from "../numbers";
import type { OpenedContent } from "./content";

type Rows = Extract<OpenedContent, { kind: "rows" }>;

/** What one line is about: rows of a sheet, the answers of a form, or a text. */
export function ContentDialog({
  title,
  below,
  icon,
  address,
  run,
  onClose,
}: {
  title: string;
  below: string;
  icon: ReactNode;
  /** Where to read it. */
  address: string;
  /** The way to the run, if there is only one. */
  run: ReactNode;
  onClose: () => void;
}) {
  const content = useContent(address);
  const isWide = typeof content === "object" && content.kind === "rows";
  return (
    <Dialog open onOpenChange={(open) => open || onClose()}>
      <DialogContent className={cn(isWide && "sm:max-w-4xl")}>
        <DialogHeader className="flex-row items-center gap-3 text-left">
          <span className="flex size-10 shrink-0 items-center justify-center rounded-lg border bg-card [&_img]:size-5 [&_svg]:size-5">
            {icon}
          </span>
          <div className="min-w-0 space-y-1">
            <DialogTitle className="break-words leading-snug">
              {title}
            </DialogTitle>
            <DialogDescription className="break-words text-xs">
              {below}
            </DialogDescription>
          </div>
        </DialogHeader>
        <div aria-live="polite" className="min-w-0 border-y py-4 text-sm">
          <Content content={content} />
        </div>
        <DialogFooter className="items-center text-sm sm:justify-between">
          <span>{run}</span>
          <DialogClose asChild>
            <Button className="max-sm:w-full">Close</Button>
          </DialogClose>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

function useContent(address: string): OpenedContent | "loading" | "failed" {
  const [content, setContent] = useState<OpenedContent | "loading" | "failed">(
    "loading",
  );
  useEffect(() => {
    const gone = new AbortController();
    fetch(address, { signal: gone.signal })
      .then((answer) => (answer.ok ? answer.json() : "failed"))
      .then(setContent)
      .catch(() => {
        if (!gone.signal.aborted) setContent("failed");
      });
    return () => gone.abort();
  }, [address]);
  return content;
}

function Content({ content }: { content: ReturnType<typeof useContent> }) {
  if (content === "loading") return <Note>Loading…</Note>;
  if (content === "failed") {
    return <Note>This could not be loaded. Close it and try again.</Note>;
  }
  switch (content.kind) {
    case "gone":
      return (
        <Note>
          The content of this run was deleted
          {content.month &&
            `, together with all runs of ${monthName(content.month)}`}
          . It was in the spreadsheet of that month.
        </Note>
      );
    case "too-large":
      return <Note>This is too large to show here.</Note>;
    case "lost":
      return (
        <Note>
          Nobody knows what the app answered, because a person said that it
          arrived.
        </Note>
      );
    case "rows":
      return <SheetRows content={content} />;
    case "fields":
      return <Records content={content} />;
    case "text":
      return <Texts texts={content.texts} />;
  }
}

const Note = ({ children }: { children: ReactNode }) => (
  <p className="py-4 text-center text-muted-foreground">{children}</p>
);

function Records({
  content: { records, count },
}: {
  content: Extract<OpenedContent, { kind: "fields" }>;
}) {
  return (
    <div className="space-y-6">
      {records.map((fields, index) => (
        // biome-ignore lint/suspicious/noArrayIndexKey: the records never move
        <section key={index}>
          {count > 1 && (
            <h3 className="mb-2 font-medium">
              {index + 1} of {inFull(count)}
            </h3>
          )}
          <dl>
            {fields.map(({ name, value }) => (
              <div
                key={name}
                className="border-b border-border/70 py-3 first:pt-0 last:border-b-0 last:pb-0"
              >
                <dt className="break-words text-xs text-muted-foreground">
                  {name}
                </dt>
                <dd className="mt-1 whitespace-pre-wrap break-words">
                  {value || "—"}
                </dd>
              </div>
            ))}
          </dl>
        </section>
      ))}
      {count > records.length && (
        <p className="text-xs text-muted-foreground">
          The first {inFull(records.length)} of {inFull(count)}.
        </p>
      )}
    </div>
  );
}

function Texts({ texts }: { texts: string[] }) {
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(texts.join("\n\n"));
      toast.success("Copied");
    } catch {
      toast.error("Failed to copy");
    }
  };
  return (
    <>
      <div className="mb-3 flex justify-end">
        <Button variant="ghost" size="sm" onClick={copy}>
          <CopyIcon />
          Copy
        </Button>
      </div>
      <ul className="divide-y">
        {texts.map((text, index) => (
          <li
            // biome-ignore lint/suspicious/noArrayIndexKey: the texts never move
            key={index}
            className="wrap-anywhere whitespace-pre-wrap py-4 leading-relaxed first:pt-0 last:pb-0"
          >
            {text || "—"}
          </li>
        ))}
      </ul>
    </>
  );
}

function SheetRows({ content }: { content: Rows }) {
  const { spreadsheet, tab, columns, rows, count, markedColumns } = content;
  const hasMarks = markedColumns.length > 0;
  /** What a step calculated stands in no row. */
  const hasNumbers = rows.some(({ number }) => number !== "");
  return (
    <>
      <div className="mb-3 flex flex-wrap items-center justify-between gap-x-4 gap-y-1">
        <p className="flex min-w-0 flex-wrap items-center gap-x-2 font-medium">
          <span className="break-words">{spreadsheet}</span>
          {spreadsheet && tab && (
            <ChevronRightIcon className="size-3.5 text-muted-foreground" />
          )}
          <span className="break-words text-muted-foreground">{tab}</span>
        </p>
        {hasMarks && (
          <p className="flex items-center gap-2 text-xs text-muted-foreground">
            <span className="relative size-3.5 overflow-hidden rounded-sm border border-primary/40 bg-primary/10">
              <Corner />
            </span>
            Changed cell
          </p>
        )}
      </div>
      <div className="themed-scrollbar overflow-x-auto rounded-lg border">
        <table className="w-full text-left">
          <thead>
            <tr className="divide-x border-b bg-muted/60 text-xs text-muted-foreground">
              {[...(hasNumbers ? ["Row"] : []), ...columns].map(
                (name, index) => (
                  <th
                    // biome-ignore lint/suspicious/noArrayIndexKey: a column may be called “Row” too
                    key={index}
                    className="px-3 py-2 font-medium whitespace-nowrap"
                  >
                    {name}
                  </th>
                ),
              )}
            </tr>
          </thead>
          <tbody>
            {rows.map(({ number, cells }, index) => (
              <tr
                // biome-ignore lint/suspicious/noArrayIndexKey: the rows never move
                key={index}
                className="divide-x border-b align-top last:border-b-0"
              >
                {hasNumbers && (
                  <td className="px-3 py-2.5 text-muted-foreground tabular-nums">
                    {number || "—"}
                  </td>
                )}
                {cells.map(({ value, isMarked }, at) => (
                  <td
                    key={columns[at]}
                    className={cn(
                      "relative min-w-24 max-w-72 px-3 py-2.5 break-words",
                      isMarked && "bg-primary/10 font-medium text-primary",
                    )}
                  >
                    {isMarked && hasMarks && <Corner />}
                    {value || <span className="text-muted-foreground">—</span>}
                    {isMarked && <span className="sr-only"> (changed)</span>}
                  </td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {hasMarks && (
        <p className="mt-3 text-xs text-muted-foreground">
          Changed columns{" "}
          <span className="ml-1 text-foreground">
            {markedColumns.join(", ")}
          </span>
        </p>
      )}
      {count > rows.length && (
        <p className="mt-3 text-xs text-muted-foreground">
          The first {inFull(rows.length)} of {inFull(count)} rows.
        </p>
      )}
    </>
  );
}

/** The mark that does not need its colour to be seen. */
const Corner = () => (
  <span
    aria-hidden="true"
    className="absolute top-0 right-0 border-t-8 border-l-8 border-t-primary border-l-transparent"
  />
);
