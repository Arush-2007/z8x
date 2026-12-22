/** Stands in for a page that a later step builds. */
export function PageTitle({ children }: { children: string }) {
  return (
    <div className="mx-auto w-full max-w-5xl">
      <div className="rounded-3xl border border-border/70 bg-card/90 px-6 py-5 shadow-sm">
        <h1 className="truncate text-2xl font-semibold tracking-tight">
          {children}
        </h1>
      </div>
    </div>
  );
}
