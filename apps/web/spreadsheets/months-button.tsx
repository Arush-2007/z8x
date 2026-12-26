"use client";

import type { MonthOfRuns } from "@z8x/adapters/postgres";
import { monthDeletedFrom, monthName } from "@z8x/core/dates";
import { limits } from "@z8x/core/limits";
import { DownloadIcon } from "lucide-react";
import { useState } from "react";
import { Button } from "../components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "../components/ui/dialog";
import { DownloadRow } from "./download-row";

/** Opens the list of the months whose runs can be downloaded. */
export function MonthsButton({
  workflowId,
  months,
}: {
  workflowId: string;
  months: MonthOfRuns[];
}) {
  const [isOpen, setIsOpen] = useState(false);
  const oldest = months.at(-1)?.month;
  if (!oldest) return null;
  return (
    <>
      <Button variant="outline" size="sm" onClick={() => setIsOpen(true)}>
        <DownloadIcon />
        Monthly spreadsheet
      </Button>
      <Dialog open={isOpen} onOpenChange={setIsOpen}>
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle>Monthly spreadsheet</DialogTitle>
          </DialogHeader>
          <div className="space-y-2.5">
            {months.map(({ month, runs }, index) => {
              const name = monthName(month);
              const isNow = index === 0;
              if (runs === 0) {
                return (
                  <p
                    key={month}
                    className="rounded-lg border border-dashed px-4 py-3.5 text-sm text-muted-foreground"
                  >
                    {name} · No runs{isNow && " so far"}
                  </p>
                );
              }
              return (
                <DownloadRow
                  key={month}
                  workflowId={workflowId}
                  month={month}
                  label={`Download ${name}`}
                >
                  {name}
                  {isNow && " · This month so far"}
                </DownloadRow>
              );
            })}
          </div>
          <DialogDescription>
            {monthName(oldest)} is deleted on {monthDeletedFrom(oldest)}. We
            remind you by email on the {limits.dayOfDeletingEmail}th.
          </DialogDescription>
        </DialogContent>
      </Dialog>
    </>
  );
}
