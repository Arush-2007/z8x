"use client";

import {
  Ban,
  Bold,
  CaseUpper,
  ChevronDown,
  Italic,
  Strikethrough,
  Underline,
} from "lucide-react";
import { useState } from "react";
import { Button } from "../../../components/ui/button";
import { Input } from "../../../components/ui/input";
import {
  Popover,
  PopoverContent,
  PopoverTrigger,
} from "../../../components/ui/popover";
import type { FormValue, Setting } from "../form";
import { Help, HelpButton } from "../help";
import { isColour } from "../summary";
import type { FieldProps } from "./field-props";

const ICONS = {
  bold: Bold,
  italic: Italic,
  underline: Underline,
  strikethrough: Strikethrough,
  capitals: CaseUpper,
};

/** How a text looks, as one bar with a button for each setting. */
export function StyleBar({
  settings,
  values,
  onChange,
}: {
  settings: Setting[];
  values: Record<string, FormValue>;
  onChange: (name: string, isOn: boolean) => void;
}) {
  const about = settings.flatMap(({ schema: { title, description } }) =>
    description ? `${title}: ${description}` : [],
  );
  return (
    <fieldset className="min-w-0">
      <legend className="mb-2 flex items-center font-semibold text-sm">
        Style
        <HelpButton name="Style" text={about.join("\n\n")} />
      </legend>
      <div className="style-bar">
        {settings.map(({ name, schema, field }) => {
          if (field.kind !== "text-style") return null;
          const Icon = ICONS[field.style];
          const isOn = values[name] === true;
          return (
            <Help key={name} id={`style-${name}`} text={schema.description}>
              <button
                type="button"
                aria-label={schema.title}
                aria-pressed={isOn}
                aria-describedby={
                  schema.description ? `style-${name}` : undefined
                }
                title={schema.description ? undefined : schema.title}
                onClick={() => onChange(name, !isOn)}
              >
                <Icon className="size-[18px]" />
              </button>
            </Help>
          );
        })}
      </div>
    </fieldset>
  );
}

const COLOURS: Record<"text" | "background", Record<string, string>> = {
  text: {
    Black: "#1F2937",
    Grey: "#5F6368",
    Red: "#B3261E",
    Orange: "#B45309",
    Green: "#0B6B3A",
    Teal: "#0F766E",
    Blue: "#174EA6",
    Purple: "#6A1B9A",
  },
  background: {
    "Light grey": "#F1F3F4",
    "Blue grey": "#DFE5F1",
    "Light red": "#FCE8E6",
    "Light orange": "#FDE7D3",
    "Light yellow": "#FCF3C5",
    "Light green": "#DDF3E4",
    "Light blue": "#E3EFFD",
    "Light purple": "#F0E6FC",
  },
};

/** A few colours that can be read well, and any other one by its code. */
export function ColourField({
  setting: { schema, field },
  value,
  onChange,
  control,
}: FieldProps<string>) {
  const [isOpen, setIsOpen] = useState(false);
  if (field.kind !== "colour") return null;
  const pick = (colour: string) => {
    onChange(colour);
    setIsOpen(false);
  };
  const colours = Object.entries(COLOURS[field.of]);
  const named = colours.find(
    ([, colour]) => colour.toLowerCase() === value.toLowerCase(),
  );
  return (
    <Popover open={isOpen} onOpenChange={setIsOpen}>
      <PopoverTrigger asChild>
        <Button
          {...control}
          type="button"
          variant="outline"
          className="h-auto min-h-[42px] w-full justify-between rounded-lg px-3 font-normal"
          aria-label={`${schema.title}: ${named?.[0] ?? (value || "None")}`}
        >
          {isColour(value) ? (
            <span
              className="h-4 min-w-0 flex-1 rounded-sm border"
              style={{ backgroundColor: value }}
            />
          ) : (
            <span className="min-w-0 wrap-anywhere text-muted-foreground">
              {value || "None"}
            </span>
          )}
          <ChevronDown className="size-4 opacity-50" />
        </Button>
      </PopoverTrigger>
      <PopoverContent align="end" className="w-56 space-y-3 p-3">
        <div className="grid grid-cols-4 gap-2">
          {colours.map(([name, colour]) => (
            <button
              key={colour}
              type="button"
              title={name}
              aria-label={name}
              aria-pressed={named?.[0] === name}
              className="h-9 rounded-md border aria-pressed:outline-2 aria-pressed:outline-primary aria-pressed:outline-offset-1"
              style={{ backgroundColor: colour }}
              onClick={() => pick(colour)}
            />
          ))}
        </div>
        <Input
          aria-label={`${schema.title}: colour code`}
          placeholder={field.placeholder}
          value={value}
          onChange={(event) => onChange(event.target.value)}
          onKeyDown={(event) => {
            if (event.key !== "Enter") return;
            // It would save the whole step.
            event.preventDefault();
            setIsOpen(false);
          }}
        />
        <Button
          type="button"
          variant="ghost"
          size="sm"
          className="w-full text-muted-foreground"
          onClick={() => pick("")}
        >
          <Ban /> None
        </Button>
      </PopoverContent>
    </Popover>
  );
}
