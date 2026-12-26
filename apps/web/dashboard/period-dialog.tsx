"use client";

import { ChevronLeftIcon, ChevronRightIcon } from "lucide-react";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { useState } from "react";
import { Button } from "../components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "../components/ui/dialog";
import { Input } from "../components/ui/input";
import { Label } from "../components/ui/label";
import { cn } from "../lib/utils";
import { changed } from "./address";
import {
  addDays,
  CHART_TITLES,
  dayName,
  daysIn,
  firstDay,
  monthStart,
  PERIOD_CHOICES,
  PERIOD_NAMES,
  type Period,
  periodOf,
  periodQuery,
  unitOf,
} from "./period";

/** Chooses days in a list, in a calendar or by typing them. */
export function PeriodDialog({
  first,
  today,
  zone,
  onClose,
}: {
  first: Period;
  today: string;
  zone: string;
  onClose: () => void;
}) {
  const router = useRouter();
  const path = usePathname();
  const query = useSearchParams();
  const [period, setPeriod] = useState(first);
  /** The first day of a period whose last one is still to be clicked. */
  const [begun, setBegun] = useState<string | null>(null);
  /** The later one of the two months. */
  const [month, setMonth] = useState(monthStart(first.to));
  const oldest = firstDay(today);

  const isInside = (day: string) => day >= oldest && day <= today;
  const isGood =
    isInside(period.from) && isInside(period.to) && period.from <= period.to;
  const days = isGood ? daysIn(period) : 0;

  const choose = (next: Period) => {
    setPeriod(next);
    setBegun(null);
    if (isInside(next.to)) setMonth(monthStart(next.to));
  };
  const click = (day: string) => {
    if (begun === null) {
      setBegun(day);
      setPeriod({ from: day, to: day, choice: null });
      return;
    }
    const [from = day, to = day] = [begun, day].sort();
    setPeriod({ from, to, choice: null });
    setBegun(null);
  };
  const apply = () => {
    const none = { period: "", from: "", to: "", page: "", open: "" };
    router.push(
      `${path}${changed(query, { ...none, ...periodQuery(period) })}`,
      { scroll: false },
    );
    onClose();
  };

  return (
    <Dialog open onOpenChange={(open) => !open && onClose()}>
      <DialogContent className="sm:max-w-3xl">
        <DialogHeader>
          <DialogTitle>Choose a period</DialogTitle>
          <DialogDescription>
            {dayName(oldest, today)} – {dayName(today, today)} · {zone}
          </DialogDescription>
        </DialogHeader>
        <div className="flex flex-col gap-5 md:flex-row">
          <ul className="flex flex-wrap gap-1 md:w-40 md:shrink-0 md:flex-col md:border-r md:pr-4">
            {PERIOD_CHOICES.map((choice) => (
              <li key={choice}>
                <button
                  type="button"
                  aria-pressed={period.choice === choice}
                  className={cn(
                    "w-full rounded-md px-3 py-1.5 text-left text-sm hover:bg-accent",
                    period.choice === choice &&
                      "bg-primary/10 font-medium text-primary",
                  )}
                  onClick={() => choose(periodOf(choice, today))}
                >
                  {PERIOD_NAMES[choice]}
                </button>
              </li>
            ))}
          </ul>
          <div className="min-w-0 flex-1 space-y-4">
            <div className="grid grid-cols-2 gap-4">
              {(["from", "to"] as const).map((end) => (
                <div key={end} className="space-y-1.5">
                  <Label htmlFor={`period-${end}`}>
                    {end === "from" ? "First day" : "Last day"}
                  </Label>
                  <Input
                    id={`period-${end}`}
                    type="date"
                    min={oldest}
                    max={today}
                    value={period[end]}
                    onChange={({ target }) =>
                      choose({ ...period, [end]: target.value, choice: null })
                    }
                  />
                </div>
              ))}
            </div>
            <div className="flex gap-6">
              {[monthStart(month, -1), month].map((start, index) => (
                <Month
                  key={start}
                  start={start}
                  period={period}
                  isInside={isInside}
                  onClick={click}
                  className={index === 0 ? "max-sm:hidden" : ""}
                  onEarlier={
                    monthStart(oldest) < start
                      ? () => setMonth(monthStart(month, -1))
                      : undefined
                  }
                  onLater={
                    month < monthStart(today)
                      ? () => setMonth(monthStart(month, 1))
                      : undefined
                  }
                  arrows={index === 0 ? "earlier" : "later"}
                />
              ))}
            </div>
          </div>
        </div>
        <DialogFooter className="items-center sm:justify-between">
          <p role="status" className="text-sm text-muted-foreground">
            {!isGood
              ? "Choose two days in the last 12 months."
              : begun
                ? "Now click the last day."
                : `${days === 1 ? "1 day" : `${days} days`} · ${CHART_TITLES[unitOf(period)]}`}
          </p>
          <div className="flex gap-2">
            <Button variant="outline" onClick={onClose}>
              Cancel
            </Button>
            <Button disabled={!isGood} onClick={apply}>
              Apply
            </Button>
          </div>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

const WEEKDAYS = ["Mo", "Tu", "We", "Th", "Fr", "Sa", "Su"];

function Month({
  start,
  period: { from, to },
  isInside,
  onClick,
  onEarlier,
  onLater,
  arrows,
  className,
}: {
  start: string;
  period: Period;
  isInside: (day: string) => boolean;
  onClick: (day: string) => void;
  onEarlier: (() => void) | undefined;
  onLater: (() => void) | undefined;
  /** On a phone there is one month, with both arrows. */
  arrows: "earlier" | "later";
  className: string;
}) {
  const at = new Date(`${start}T00:00:00Z`);
  const name = at.toLocaleDateString("en-GB", {
    month: "long",
    year: "numeric",
    timeZone: "UTC",
  });
  const before = (at.getUTCDay() + 6) % 7;
  const count = daysIn({ from: start, to: monthStart(start, 1) }) - 1;
  const arrow = "size-8";
  return (
    <fieldset className={cn("min-w-0 flex-1", className)}>
      <legend className="sr-only">{name}</legend>
      <div className="mb-2 flex h-8 items-center justify-between">
        <Button
          variant="ghost"
          size="icon"
          className={cn(arrow, arrows === "later" && "sm:invisible")}
          aria-label="Earlier month"
          disabled={!onEarlier}
          onClick={onEarlier}
        >
          <ChevronLeftIcon />
        </Button>
        <p aria-hidden="true" className="text-sm font-semibold">
          {name}
        </p>
        <Button
          variant="ghost"
          size="icon"
          className={cn(arrow, arrows === "earlier" && "invisible")}
          aria-label="Later month"
          disabled={!onLater}
          onClick={onLater}
        >
          <ChevronRightIcon />
        </Button>
      </div>
      <div className="grid grid-cols-7 gap-y-0.5 text-center text-sm">
        {WEEKDAYS.map((day) => (
          <span
            key={day}
            aria-hidden="true"
            className="py-1 text-xs text-muted-foreground"
          >
            {day}
          </span>
        ))}
        {Array.from({ length: count }, (_, index) => {
          const day = addDays(start, index);
          const isEnd = day === from || day === to;
          const isBetween = day > from && day < to;
          return (
            <button
              key={day}
              type="button"
              disabled={!isInside(day)}
              aria-pressed={isEnd || isBetween}
              aria-label={dayName(day, day)}
              style={index === 0 ? { gridColumnStart: before + 1 } : undefined}
              className={cn(
                "h-8 tabular-nums outline-none focus-visible:ring-[3px] focus-visible:ring-ring/50 disabled:text-muted-foreground/50",
                isEnd
                  ? "rounded-md bg-primary font-medium text-primary-foreground"
                  : isBetween
                    ? "bg-primary/10 text-primary"
                    : "rounded-md enabled:hover:bg-accent",
              )}
              onClick={() => onClick(day)}
            >
              {index + 1}
            </button>
          );
        })}
      </div>
    </fieldset>
  );
}
