"use client";

import { CalendarDays, Check } from "lucide-react";
import { useState } from "react";
import { Button } from "../../../components/ui/button";
import {
  Popover,
  PopoverContent,
  PopoverTrigger,
} from "../../../components/ui/popover";
import { cn } from "../../../lib/utils";
import { VariableInput } from "../picker/variable-input";
import { Calendar } from "./calendar";
import {
  dayOf,
  meaningOf,
  SHORTCUTS,
  savedDate,
  savedDay,
  shownDate,
} from "./date-text";
import type { FieldProps } from "./field-props";

/** A day: typed, picked in a calendar, moving with the run, or from a field. */
export function DateField({
  setting,
  value,
  onChange,
  control,
}: FieldProps<string>) {
  const [isOpen, setIsOpen] = useState(false);
  /** Kept as it was typed, while it is still what is saved. */
  const [typed, setTyped] = useState({ text: "", saved: "" });
  const text = typed.saved === value ? typed.text : shownDate(value);

  const save = (saved: string, text = shownDate(saved)) => {
    setTyped({ text, saved });
    onChange(saved);
  };
  return (
    <>
      <VariableInput
        {...control}
        button="narrow"
        opensOnFocus={false}
        placeholder={setting.field.placeholder}
        value={text}
        onChange={(text) => save(savedDate(text), text)}
      >
        <Popover open={isOpen} onOpenChange={setIsOpen} modal>
          <PopoverTrigger asChild>
            <Button
              type="button"
              variant="outline"
              size="icon-lg"
              aria-label="Pick a date"
            >
              <CalendarDays />
            </Button>
          </PopoverTrigger>
          <PopoverContent
            align="end"
            aria-label="Calendar"
            className="w-80 rounded-xl p-3"
          >
            <Calendar
              chosen={dayOf(value)}
              today={dayOf("today") ?? 0}
              onPick={(day) => {
                save(savedDay(day));
                setIsOpen(false);
              }}
            />
          </PopoverContent>
        </Popover>
      </VariableInput>
      <div className="flex flex-wrap gap-1.5">
        {SHORTCUTS.map(({ title, value: shortcut }) => {
          const isChosen = value.trim().toLowerCase() === shortcut;
          return (
            <Button
              key={shortcut}
              type="button"
              variant="outline"
              size="sm"
              aria-pressed={isChosen}
              className={cn(
                "rounded-lg font-normal text-[13px]",
                isChosen && "border-primary bg-primary/10 text-primary",
              )}
              onClick={() => save(shortcut)}
            >
              {isChosen ? <Check /> : null}
              {title}
            </Button>
          );
        })}
      </div>
      <p aria-live="polite" className="text-[13px] text-muted-foreground">
        {meaningOf(value)}
      </p>
    </>
  );
}
