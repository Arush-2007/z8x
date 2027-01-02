"use client";

import { CircleAlert } from "lucide-react";
import type { ReactNode } from "react";
import { Button } from "../../../components/ui/button";
import { useBeside } from "../beside";
import type { Setting } from "../form";
import { useSheet } from "./sheet-context";

/**
 * While no column has a name, nothing else about the tab can be set. So this stands
 * in the place of all other settings, and asks for the row with the names.
 */
export function HeadingMissing({
  settings,
  show,
  children,
}: {
  settings: Setting[];
  show: (setting: Setting) => ReactNode;
  children: ReactNode;
}) {
  const beside = useBeside();
  const { seen, isReading, reload } = useSheet();
  const file = settings.find(({ field }) => field.kind === "google-sheet");
  const names = file?.field.kind === "google-sheet" ? file.field : null;
  const heading = beside.settings.find(
    ({ name }) => name === names?.headingSetting,
  );
  if (!file || !heading || seen?.columns?.length !== 0) return children;
  return (
    <>
      <div className="step-places">
        {settings
          .filter(
            ({ name }) => name === file.name || name === names?.tabSetting,
          )
          .map(show)}
      </div>
      <div className="flex items-start gap-3 border-t pt-5">
        <CircleAlert className="mt-0.5 size-5 shrink-0 text-amber-600 dark:text-amber-400" />
        <div className="min-w-0 flex-1 space-y-4">
          <div role="status">
            <h3 className="font-semibold">Column headers missing</h3>
            <p className="text-muted-foreground text-sm">
              Choose the row that contains your column names.
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-3">
            {show(heading)}
            <Button
              type="button"
              variant="outline"
              className="text-primary"
              disabled={isReading}
              onClick={reload}
            >
              {isReading ? "Loading…" : "Reload"}
            </Button>
          </div>
        </div>
      </div>
    </>
  );
}
