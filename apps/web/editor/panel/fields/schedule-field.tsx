"use client";

import { useState } from "react";
import { Input } from "../../../components/ui/input";
import { Label } from "../../../components/ui/label";
import { RadioGroup, RadioGroupItem } from "../../../components/ui/radio-group";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "../../../components/ui/select";
import { Help, HelpButton } from "../help";
import type { FieldProps } from "./field-props";
import {
  buildCron,
  cronToPreset,
  type SchedulePreset,
  WEEKDAYS,
  within,
} from "./schedule-presets";

type Kind = SchedulePreset["kind"];

/** A schedule in words. It is saved as the cron text that it makes. */
export function ScheduleField({
  setting,
  value,
  onChange,
  control,
}: FieldProps<string>) {
  // Kept apart from the cron text, so that changing the kind and back loses
  // nothing, and a daily time can be shown as cron.
  const [choice, setChoice] = useState({
    minute: 0,
    hour: 9,
    weekday: 1,
    ...cronToPreset(value),
  });
  const { kind, weekday } = choice;

  const change = (changed: Partial<typeof choice>) => {
    const next = { ...choice, ...changed } as typeof choice;
    setChoice(next);
    onChange(buildCron({ ...next, cron: value } as SchedulePreset));
  };
  const numberInput = (name: "minute" | "hour", label: string, max: number) => (
    <div className="space-y-1">
      <Label
        className="font-normal text-[13px] text-muted-foreground"
        htmlFor={`${control.id}-${name}`}
      >
        {label}
      </Label>
      <Input
        id={`${control.id}-${name}`}
        type="number"
        min={0}
        max={max}
        className="w-24"
        value={choice[name]}
        onChange={(event) =>
          // At once, so that the field always shows what is saved.
          change({
            [name]: within(Number.parseInt(event.target.value, 10), 0, max),
          })
        }
      />
    </div>
  );

  return (
    <div className="space-y-5">
      <RadioGroup
        value={kind}
        onValueChange={(kind) => change({ kind: kind as Kind })}
        aria-label="How often"
        className="gap-2"
      >
        <Label className="flex items-center gap-2 font-normal">
          <RadioGroupItem value="hourly" /> Every hour
        </Label>
        <Label className="flex items-center gap-2 font-normal">
          <RadioGroupItem value="daily" /> Every day
        </Label>
        <Label className="flex items-center gap-2 font-normal">
          <RadioGroupItem value="weekly" /> Every week
        </Label>
        <Label className="flex items-center gap-2 font-normal">
          <RadioGroupItem value="custom" /> Advanced (cron)
        </Label>
      </RadioGroup>

      {kind === "hourly" ? (
        <div className="flex items-end gap-2">
          {numberInput("minute", "At minute", 59)}
          <p className="pb-2 text-muted-foreground text-sm">past every hour</p>
        </div>
      ) : null}

      {kind === "daily" || kind === "weekly" ? (
        <div className="flex flex-wrap items-end gap-2">
          {kind === "weekly" ? (
            <div className="space-y-1">
              <Label
                className="font-normal text-[13px] text-muted-foreground"
                htmlFor={`${control.id}-day`}
              >
                Day
              </Label>
              <Select
                value={String(weekday)}
                onValueChange={(day) => change({ weekday: Number(day) })}
              >
                <SelectTrigger id={`${control.id}-day`} className="w-36">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {WEEKDAYS.map((day, index) => (
                    <SelectItem key={day} value={String(index)}>
                      {day}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
          ) : null}
          {numberInput("hour", "Hour", 23)}
          <span className="pb-2 text-lg">:</span>
          {numberInput("minute", "Minute", 59)}
        </div>
      ) : null}

      {kind === "custom" ? (
        <Help
          id={`${control.id}-help`}
          text={setting.schema.description}
          className="grid gap-1.5"
        >
          <div className="setting-label">
            <Label
              className="font-normal text-[13px] text-muted-foreground"
              htmlFor={control.id}
            >
              {setting.schema.title}
            </Label>
            <HelpButton
              name={setting.schema.title ?? "cron"}
              text={setting.schema.description}
            />
          </div>
          <Input
            {...control}
            aria-describedby={
              [
                setting.schema.description && `${control.id}-help`,
                control["aria-describedby"],
              ]
                .filter(Boolean)
                .join(" ") || undefined
            }
            placeholder={setting.field.placeholder}
            className="font-mono"
            autoComplete="off"
            value={value}
            onChange={(event) => onChange(event.target.value)}
          />
        </Help>
      ) : null}
    </div>
  );
}
