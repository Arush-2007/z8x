"use client";

import { ChevronLeft, ChevronRight } from "lucide-react";
import { useRef, useState } from "react";
import { flushSync } from "react-dom";
import { Button } from "../../../components/ui/button";
import { cn } from "../../../lib/utils";
import {
  dayAfterKey,
  daysOfMonth,
  inWords,
  monthFrom,
  monthInWords,
} from "./date-text";

const WEEK = ["Mo", "Tu", "We", "Th", "Fr", "Sa", "Su"];

/** One month, in which a person picks a day. Every day is as if it were UTC. */
export function Calendar({
  chosen,
  today,
  onPick,
}: {
  chosen: number | null;
  today: number;
  onPick: (day: number) => void;
}) {
  const daysRef = useRef<HTMLDivElement>(null);
  /** The only day that the tab key reaches. The arrow keys move it. */
  const [active, setActive] = useState(chosen ?? today);
  const month = monthFrom(active, 0);
  const { empty, days } = daysOfMonth(month);

  const goTo = (day: number) => {
    flushSync(() => setActive(day));
    daysRef.current?.querySelector<HTMLElement>('[tabindex="0"]')?.focus();
  };
  const turn = (by: 1 | -1, name: string) => (
    <Button
      type="button"
      variant="ghost"
      size="icon-sm"
      aria-label={name}
      onClick={() => setActive(monthFrom(month, by))}
    >
      {by < 0 ? <ChevronLeft /> : <ChevronRight />}
    </Button>
  );

  return (
    <div>
      <div className="flex items-center justify-between">
        {turn(-1, "Previous month")}
        <span aria-live="polite" className="font-medium text-sm">
          {monthInWords(month)}
        </span>
        {turn(1, "Next month")}
      </div>
      <div
        ref={daysRef}
        className="mt-1.5 grid grid-cols-7 gap-0.5 text-center text-sm tabular-nums"
      >
        {WEEK.map((name) => (
          <span
            key={name}
            aria-hidden
            className="py-1.5 text-muted-foreground text-xs"
          >
            {name}
          </span>
        ))}
        {days.map((day, index) => (
          <button
            key={day}
            type="button"
            aria-label={inWords(day)}
            aria-pressed={day === chosen}
            tabIndex={day === active ? 0 : -1}
            style={index === 0 ? { gridColumnStart: empty + 1 } : undefined}
            className={cn(
              "rounded-lg py-2 leading-5 outline-none hover:bg-accent focus-visible:ring-[3px] focus-visible:ring-ring/50",
              day === today && "ring-1 ring-primary ring-inset",
              day === chosen &&
                "bg-primary text-primary-foreground hover:bg-primary/90",
            )}
            onClick={() => onPick(day)}
            onKeyDown={(event) => {
              const next = dayAfterKey(day, event.key);
              if (next === null) return;
              event.preventDefault();
              goTo(next);
            }}
          >
            {new Date(day).getUTCDate()}
          </button>
        ))}
      </div>
    </div>
  );
}
