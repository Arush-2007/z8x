import type { ReactNode } from "react";
import { cn } from "../lib/utils";

/** One white box of the page. */
export function Section({
  title,
  beside,
  side,
  children,
  className,
  id,
}: {
  title: string;
  /** Small text after the title. */
  beside?: ReactNode;
  /** At the other end of the line. */
  side?: ReactNode;
  children: ReactNode;
  className?: string;
  id?: string;
}) {
  return (
    <section
      id={id}
      aria-label={title}
      className={cn(
        "min-w-0 scroll-mt-4 rounded-2xl border border-border/80 bg-card shadow-sm",
        className,
      )}
    >
      <div className="flex min-h-14 flex-wrap items-center justify-between gap-x-4 gap-y-2 px-5 py-3">
        <div className="flex min-w-0 flex-wrap items-baseline gap-x-4 gap-y-0.5">
          <h2 className="font-semibold">{title}</h2>
          {beside && <p className="text-xs text-muted-foreground">{beside}</p>}
        </div>
        {side}
      </div>
      {children}
    </section>
  );
}
