import type { ReactNode } from "react";

/** A whole page that says what went wrong, with buttons below. */
export function ProblemPage({
  label,
  title,
  text,
  children,
}: {
  label: ReactNode;
  title: string;
  text: string;
  children: ReactNode;
}) {
  return (
    <div className="flex min-h-svh flex-col items-center justify-center gap-6 bg-background px-6 text-center">
      <div className="space-y-2">
        <p className="text-sm font-medium text-muted-foreground">{label}</p>
        <h1 className="text-2xl font-semibold tracking-tight text-foreground">
          {title}
        </h1>
        <p className="max-w-md text-sm text-muted-foreground">{text}</p>
      </div>
      <div className="flex flex-wrap items-center justify-center gap-3">
        {children}
      </div>
    </div>
  );
}
