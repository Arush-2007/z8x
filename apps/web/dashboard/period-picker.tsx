"use client";

import { CalendarDaysIcon, ChevronDownIcon } from "lucide-react";
import { useState } from "react";
import { later } from "../components/later";
import { Button } from "../components/ui/button";
import { daysName, PERIOD_NAMES, type Period } from "./period";

const PeriodDialog = later(() =>
  import("./period-dialog").then((loaded) => loaded.PeriodDialog),
);

/** The days that the page is about. */
export function PeriodPicker({
  period,
  today,
  zone,
}: {
  period: Period;
  today: string;
  zone: string;
}) {
  const [isOpen, setIsOpen] = useState(false);
  const close = () => setIsOpen(false);
  return (
    <>
      <Button
        variant="outline"
        className="bg-card"
        aria-haspopup="dialog"
        onPointerEnter={PeriodDialog.preload}
        onFocus={PeriodDialog.preload}
        onClick={() => setIsOpen(true)}
      >
        <CalendarDaysIcon />
        {period.choice ? PERIOD_NAMES[period.choice] : daysName(period, today)}
        <ChevronDownIcon className="text-muted-foreground" />
      </Button>
      {isOpen && (
        <PeriodDialog
          first={period}
          today={today}
          zone={zone}
          onClose={close}
          onFailed={close}
        />
      )}
    </>
  );
}
