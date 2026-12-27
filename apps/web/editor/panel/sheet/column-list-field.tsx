"use client";

import { findColumn } from "@z8x/core/columns";
import { ChevronDownIcon } from "lucide-react";
import { createContext, use, useId, useState } from "react";
import { Button } from "../../../components/ui/button";
import { Checkbox } from "../../../components/ui/checkbox";
import {
  Popover,
  PopoverContent,
  PopoverTrigger,
} from "../../../components/ui/popover";
import { cn } from "../../../lib/utils";
import type { FieldProps } from "../fields/field-props";
import { type Form, ITSELF, type ListItem, newItem, placeIn } from "../form";
import { Messages } from "../message";
import { usePanel } from "../panel-context";
import { MissingNote, RED_TEXT } from "./notice";

/** The other items of the list around it. */
export const TakenColumns = createContext<Form[]>([]);

/**
 * Several columns of the chosen tab, for a list whose items are one column each.
 * The field's `placeholder` says what it means when none is chosen.
 */
export function ColumnListField({
  setting: { schema, field },
  columns,
  value,
  onChange,
  place,
  control,
}: FieldProps<ListItem[]> & { columns: string[] }) {
  const id = useId();
  const [isOpen, setIsOpen] = useState(false);
  const { problems } = usePanel();
  const { title = "" } = schema;
  /** What choosing none means. Without it, there must be one. */
  const none = field.placeholder;
  const others = use(TakenColumns);

  const chosen = value.flatMap((item) => {
    const written = String(item.form.values[ITSELF] ?? "").trim();
    if (written === "") return [];
    const column = columns[findColumn(columns, written)];
    const name = column ?? `${written} (not found)`;
    return { key: item.key, written, column, name };
  });
  const taken = new Set(
    field.isOnlyOnce
      ? others.flatMap(({ values }) =>
          ((values[place.split(".").at(-1) ?? ""] ?? []) as ListItem[]).map(
            ({ form }) =>
              findColumn(columns, String(form.values[ITSELF] ?? "")),
          ),
        )
      : [],
  );
  const missing = chosen.filter(({ column }) => column === undefined);
  const messages = [
    ...new Set(
      value.flatMap((_, index) => problems.get(placeIn(place, index)) ?? []),
    ),
  ];

  const keep = (keys: string[]) =>
    value.filter(({ key }) => keys.includes(key));
  const toggle = (column: string) => {
    const others = chosen.filter((one) => one.column !== column);
    const kept = keep(others.map(({ key }) => key));
    if (others.length < chosen.length) return onChange(kept);
    const added = newItem(schema, field);
    const form = { ...added.form, values: { [ITSELF]: column } };
    onChange([...kept, { ...added, form }]);
  };
  const remove = (gone: string) =>
    onChange(keep(chosen.flatMap(({ key }) => (key === gone ? [] : key))));

  return (
    <div className="space-y-2">
      <Popover open={isOpen} onOpenChange={setIsOpen} modal>
        <PopoverTrigger asChild>
          <button
            type="button"
            {...control}
            aria-invalid={missing.length > 0 || control["aria-invalid"]}
            aria-label={`${title}: ${chosen.map(({ name }) => name).join(", ") || (none ?? "None")}`}
            className="flex min-h-11 w-full items-center justify-between gap-2 rounded-xl border border-input bg-background px-2 py-1.5 text-left text-sm shadow-xs outline-none transition-[color,box-shadow] hover:shadow-sm focus-visible:border-ring focus-visible:ring-[3px] focus-visible:ring-ring/50 aria-invalid:border-destructive"
          >
            <span className="flex min-w-0 flex-wrap gap-1.5">
              {chosen.map(({ key, name, column }) => (
                <span
                  key={key}
                  className={cn(
                    "wrap-anywhere rounded-md px-2.5 py-1 text-[13px]",
                    column === undefined
                      ? ["bg-red-500/10", RED_TEXT]
                      : "bg-primary/10 text-primary",
                  )}
                >
                  {name}
                </span>
              ))}
              {chosen.length === 0 ? (
                <span className="px-1 text-muted-foreground">
                  {none ?? `Choose ${title.toLowerCase()}`}
                </span>
              ) : null}
            </span>
            <ChevronDownIcon
              aria-hidden
              className="mr-1 size-4 shrink-0 text-muted-foreground opacity-50"
            />
          </button>
        </PopoverTrigger>
        <PopoverContent
          aria-label={title}
          className="flex max-h-(--radix-popover-content-available-height) w-(--radix-popover-trigger-width) flex-col rounded-xl p-0"
        >
          <p className="px-4 pt-4 pb-1 font-medium text-sm">{title}</p>
          <div className="max-h-72 min-h-0 overflow-y-auto px-4">
            {missing.map(({ key, name }) => (
              <Choice
                key={key}
                id={`${id}-${key}`}
                name={name}
                isMissing
                isChosen
                onToggle={() => remove(key)}
              />
            ))}
            {columns.map((name, index) => (
              <Choice
                key={name}
                id={`${id}-${index}`}
                name={name}
                isChosen={chosen.some(({ column }) => column === name)}
                // One that is chosen twice can still be taken out.
                isTaken={
                  taken.has(index) &&
                  !chosen.some(({ column }) => column === name)
                }
                onToggle={() => toggle(name)}
              />
            ))}
          </div>
          <div className="flex items-center justify-between gap-3 p-4 pt-3">
            {none ? (
              <Button
                type="button"
                variant="link"
                className="px-0"
                disabled={value.length === 0}
                onClick={() => onChange([])}
              >
                {none}
              </Button>
            ) : (
              <span className="text-[13px] text-muted-foreground">
                {chosen.length} selected
              </span>
            )}
            <Button type="button" onClick={() => setIsOpen(false)}>
              Done
            </Button>
          </div>
        </PopoverContent>
      </Popover>
      {messages.length > 0 ? (
        <Messages messages={messages} />
      ) : missing.length > 0 ? (
        <MissingNote>
          {missing.map(({ written }) => `“${written}”`).join(", ")}{" "}
          {missing.length === 1
            ? "is missing from this tab. Open the list to replace it."
            : "are missing from this tab. Open the list to replace them."}
        </MissingNote>
      ) : null}
    </div>
  );
}

function Choice({
  id,
  name,
  isMissing = false,
  isChosen,
  isTaken = false,
  onToggle,
}: {
  id: string;
  name: string;
  isMissing?: boolean;
  isChosen: boolean;
  /** Another item of the list has it. */
  isTaken?: boolean;
  onToggle: () => void;
}) {
  return (
    <div className="flex items-start gap-2.5">
      <Checkbox
        id={id}
        checked={isChosen}
        disabled={isTaken}
        onCheckedChange={onToggle}
        className="mt-2.5 border-muted-foreground/50"
      />
      <label
        htmlFor={id}
        className={cn(
          "wrap-anywhere min-w-0 flex-1 py-2 text-sm leading-5",
          isTaken ? "text-muted-foreground" : "cursor-pointer",
          isMissing && RED_TEXT,
        )}
      >
        {name}
      </label>
      {isTaken ? (
        <span className="shrink-0 py-2 text-muted-foreground text-xs leading-5">
          Already used
        </span>
      ) : null}
    </div>
  );
}
