"use client";

import { CopyIcon } from "lucide-react";
import { type ReactNode, useState } from "react";
import { toast } from "../components/toast";
import { Button } from "../components/ui/button";
import { cn } from "../lib/utils";
import type { Items, SentItem, Source } from "./step-data";

/** One part of a step's data, as tables with a switch to the exact JSON. */
export function DataSection({
  label,
  raw,
  children,
}: {
  label: string;
  /** Undefined when there is nothing behind the text. */
  raw?: unknown;
  children: ReactNode;
}) {
  const [isRaw, setIsRaw] = useState(false);
  const hasRaw = raw !== undefined;
  return (
    <section aria-label={label}>
      <div className="mb-1 flex items-center justify-between">
        <p className="text-xs font-medium text-muted-foreground">{label}</p>
        {hasRaw && (
          <div className="flex items-center gap-1">
            {[false, true].map((raw) => (
              <Button
                key={String(raw)}
                variant={isRaw === raw ? "secondary" : "ghost"}
                size="sm"
                className="h-6 px-2 text-xs"
                aria-pressed={isRaw === raw}
                onClick={() => setIsRaw(raw)}
              >
                {raw ? "Raw" : "Friendly"}
              </Button>
            ))}
            <CopyButton value={raw} />
          </div>
        )}
      </div>
      {hasRaw && isRaw ? (
        <pre className="max-h-64 overflow-auto rounded bg-muted p-2 font-mono text-xs">
          {JSON.stringify(raw, null, 2)}
        </pre>
      ) : (
        children
      )}
    </section>
  );
}

function CopyButton({ value }: { value: unknown }) {
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(JSON.stringify(value, null, 2));
      toast.success("Copied");
    } catch {
      toast.error("Failed to copy");
    }
  };
  return (
    <Button
      variant="ghost"
      size="sm"
      className="h-6 px-2 text-xs"
      onClick={copy}
    >
      <CopyIcon className="size-3.5" />
      Copy
    </Button>
  );
}

/** One item as a list of its fields, and several as one row each. */
export function ItemsTable({ items }: { items: Items }) {
  const { columns, rows, count, unknown } = items;
  const [only] = rows;
  if (count === 0) return <Note>There were no items.</Note>;
  if (columns.length === 0) {
    return (
      <Note>
        No recognized fields in this run — switch to Raw to see everything.
      </Note>
    );
  }
  if (count === 1 && only) {
    return (
      <Table head={["Field", "Value"]} className="table-fixed">
        {columns.map((column, at) => (
          <tr key={column} className="border-b align-top last:border-b-0">
            <td className="w-1/3 break-words px-2 py-1.5 text-xs font-medium text-muted-foreground">
              {column}
            </td>
            <td className="px-2 py-1.5">
              <Value value={only[at]} />
            </td>
          </tr>
        ))}
      </Table>
    );
  }
  return (
    <div className="space-y-1">
      <p className="text-sm">{count} items</p>
      <Table head={["", ...columns]}>
        {rows.map((row, at) => (
          <tr
            // biome-ignore lint/suspicious/noArrayIndexKey: the items never move
            key={at}
            className="border-b align-top last:border-b-0"
          >
            <td className="w-10 px-2 py-1.5 text-xs font-medium text-muted-foreground">
              {at + 1}
            </td>
            {columns.map((column, place) => (
              <td key={column} className="px-2 py-1.5">
                <Value value={row[place]} />
              </td>
            ))}
          </tr>
        ))}
      </Table>
      {unknown > 0 && (
        <p className="text-xs italic text-muted-foreground">
          What the app answered for {unknown} of them is not known, because a
          person said that {unknown === 1 ? "it" : "they"} arrived.
        </p>
      )}
      {count > rows.length && (
        <p className="text-xs italic text-muted-foreground">
          Only the first {rows.length} are shown.
        </p>
      )}
    </div>
  );
}

/** The values a step used, one table for each step they came from. */
export function SourceTables({ sources }: { sources: Source[] }) {
  if (sources.length === 0) {
    return <Note>This step didn't use any data from previous steps.</Note>;
  }
  return (
    <div className="space-y-2">
      {sources.map((source) => (
        <div key={source.name}>
          <p className="mb-1 text-xs font-semibold uppercase tracking-wide text-muted-foreground">
            {source.name}
          </p>
          <ItemsTable items={source} />
        </div>
      ))}
    </div>
  );
}

export function SentItemData({ item }: { item: SentItem }) {
  return item.settings ? (
    <ItemsTable items={item.settings} />
  ) : (
    <SourceTables sources={item.sources} />
  );
}

function Table({
  head,
  className,
  children,
}: {
  head: string[];
  className?: string;
  children: ReactNode;
}) {
  return (
    <div className="overflow-x-auto rounded-md border">
      <table className={cn("w-full text-sm", className)}>
        <thead>
          <tr className="border-b bg-muted/60 text-xs text-muted-foreground">
            {head.map((name, at) => (
              <th
                key={name}
                className={cn(
                  "whitespace-nowrap px-2 py-1 text-left font-medium",
                  at === 0 && (name ? "w-1/3" : "w-10"),
                )}
              >
                {name}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>{children}</tbody>
      </table>
    </div>
  );
}

function Value({ value }: { value: unknown }) {
  if (value === null || value === undefined || value === "") {
    return <span className="text-sm text-muted-foreground">—</span>;
  }
  if (typeof value !== "object") {
    return <span className="break-words text-sm">{String(value)}</span>;
  }
  return (
    <pre className="max-h-40 overflow-auto rounded bg-background p-1.5 font-mono text-xs">
      {JSON.stringify(value, null, 2)}
    </pre>
  );
}

export function Note({
  isError = false,
  children,
}: {
  isError?: boolean;
  children: ReactNode;
}) {
  return (
    <p
      className={cn(
        "rounded p-2 text-xs",
        isError
          ? "bg-red-50 text-red-800 dark:bg-red-950/40 dark:text-red-300"
          : "bg-muted italic text-muted-foreground",
      )}
    >
      {children}
    </p>
  );
}
