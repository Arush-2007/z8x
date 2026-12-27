"use client";

import { BanIcon, CheckIcon, ChevronDownIcon, PipetteIcon } from "lucide-react";
import { useId, useState } from "react";
import { Button } from "../../../components/ui/button";
import { Input } from "../../../components/ui/input";
import { Label } from "../../../components/ui/label";
import {
  Popover,
  PopoverContent,
  PopoverTrigger,
} from "../../../components/ui/popover";
import type { FieldProps } from "../fields/field-props";
import { colourIn } from "./rule-text";

/** The dark ones need a white tick. */
const LIGHT = [
  "Light grey #ECEEF0",
  "Light green #B8E3CE",
  "Light yellow #FDEAB2",
  "Light red #F4C7C3",
  "Light blue #CAE3FF",
  "Light purple #E3D6FC",
  "Light orange #FFD7B1",
  "Light teal #C1EAE9",
  "White #FFFFFF",
  "Grey #D4D8DE",
];
const DARK = [
  "Middle grey #8C96A5",
  "Dark grey #535C6C",
  "Black #24272B",
  "Green #166C45",
  "Brown #A95A00",
  "Red #B72832",
  "Blue #0066CE",
  "Purple #7043B5",
  "Orange #B24812",
  "Teal #116971",
];
const COLOURS = [...LIGHT, ...DARK].map((named) => {
  const [name = "", hex = ""] = named.split(/ (?=#)/);
  return { name, hex, isLight: LIGHT.includes(named) };
});

/** What the window of the browser shows before a colour is chosen. */
const FIRST = "#FDEAB2";

/** A colour out of a few that go well together, or any other. */
export function ColourField({
  setting,
  value,
  onChange,
  control,
  none = "None",
  noneColour,
}: FieldProps<string> & {
  /** What it is called when there is no colour. */
  none?: string;
  /** The colour that this means, if it is one. */
  noneColour?: string;
}) {
  const { title = "Colour" } = setting.schema;
  const [isOpen, setIsOpen] = useState(false);
  /** The colour of one's own, while it is typed. Null while the list is shown. */
  const [typed, setTyped] = useState<string | null>(null);
  const hexId = useId();
  const chosen = colourIn(value);
  const own = colourIn(typed ?? "");
  const [isRefused, setIsRefused] = useState(false);

  const open = (isOpen: boolean) => {
    setIsOpen(isOpen);
    setTyped(null);
    setIsRefused(false);
  };
  const choose = (colour: string) => {
    onChange(colour);
    open(false);
  };
  const type = (text: string) => {
    setTyped(text);
    setIsRefused(false);
  };
  const apply = () => (own ? choose(own) : setIsRefused(true));

  return (
    <Popover open={isOpen} onOpenChange={open}>
      <PopoverTrigger asChild>
        <Button
          {...control}
          type="button"
          variant="outline"
          aria-label={`${title}: ${nameOf(chosen) ?? none}`}
          className="w-full min-w-0 justify-start px-2.5 font-normal"
        >
          {chosen || noneColour ? (
            <Swatch colour={chosen || (noneColour ?? "")} />
          ) : (
            <BanIcon className="size-4 opacity-60" />
          )}
          <span className="min-w-0 flex-1 text-left">{title}</span>
          <ChevronDownIcon className="size-4 opacity-50" />
        </Button>
      </PopoverTrigger>
      <PopoverContent align="start" className="w-auto max-w-[92vw] p-3">
        {typed === null ? (
          <div className="space-y-3">
            <div className="flex items-center justify-between gap-3">
              <p className="font-medium text-sm">{title}</p>
              <Button
                type="button"
                variant="link"
                size="sm"
                className="h-auto px-1 py-0"
                onClick={() => choose("")}
              >
                {none}
              </Button>
            </div>
            <div className="grid grid-cols-7 gap-2">
              {COLOURS.map(({ name, hex, isLight }) => (
                <button
                  key={hex}
                  type="button"
                  title={name}
                  aria-label={name}
                  aria-pressed={hex === chosen}
                  onClick={() => choose(hex)}
                  style={{ backgroundColor: hex }}
                  className="flex size-8 cursor-pointer items-center justify-center rounded-md border border-black/20 outline-none transition-transform hover:scale-105 focus-visible:ring-[3px] focus-visible:ring-ring/50 aria-pressed:ring-2 aria-pressed:ring-primary"
                >
                  {hex === chosen ? (
                    <CheckIcon
                      className="size-4"
                      color={isLight ? "#222529" : "#FFFFFF"}
                    />
                  ) : null}
                </button>
              ))}
            </div>
            <div className="border-t pt-2">
              <Button
                type="button"
                variant="link"
                size="sm"
                onClick={() => type(chosen || FIRST)}
              >
                <PipetteIcon className="size-4" />
                Custom colour
              </Button>
            </div>
          </div>
        ) : (
          <div className="w-72 space-y-3">
            <p className="font-medium text-sm">Custom colour</p>
            <div className="flex items-end gap-3">
              <input
                type="color"
                aria-label="Choose any colour"
                value={(own || chosen || FIRST).toLowerCase()}
                onChange={(event) => type(event.target.value.toUpperCase())}
                className="size-14 shrink-0 cursor-pointer rounded-md border bg-transparent p-0.5"
              />
              <div className="min-w-0 flex-1 space-y-2">
                <Label htmlFor={hexId}>Hex colour</Label>
                <Input
                  id={hexId}
                  autoComplete="off"
                  spellCheck={false}
                  maxLength={7}
                  placeholder="#F4B953"
                  value={typed}
                  aria-invalid={isRefused}
                  aria-describedby={`${hexId}-help`}
                  onChange={(event) => type(event.target.value)}
                  onKeyDown={(event) => {
                    if (event.key !== "Enter") return;
                    // Otherwise it would save the rule around it.
                    event.preventDefault();
                    apply();
                  }}
                />
              </div>
            </div>
            <p
              id={`${hexId}-help`}
              role={isRefused ? "alert" : undefined}
              className={
                isRefused
                  ? "text-destructive text-sm"
                  : "text-muted-foreground text-xs"
              }
            >
              {isRefused
                ? "Use # and six digits, such as #F4B953."
                : "Click the colour square, or type a hex code."}
            </p>
            <div className="flex justify-end gap-2">
              <Button
                type="button"
                variant="outline"
                onClick={() => setTyped(null)}
              >
                Cancel
              </Button>
              <Button type="button" onClick={apply}>
                Apply
              </Button>
            </div>
          </div>
        )}
      </PopoverContent>
    </Popover>
  );
}

const nameOf = (colour: string): string | undefined =>
  COLOURS.find(({ hex }) => hex === colour)?.name ?? (colour || undefined);

const Swatch = ({ colour }: { colour: string }) => (
  <span
    aria-hidden
    style={{ backgroundColor: colour }}
    className="size-5 shrink-0 rounded border border-black/20 dark:border-white/30"
  />
);
