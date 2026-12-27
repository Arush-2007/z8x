"use client";

import { Plus, Trash2 } from "lucide-react";
import type { ReactNode } from "react";
import { Button } from "../../../components/ui/button";
import { Input } from "../../../components/ui/input";
import { cn } from "../../../lib/utils";
import type { Row } from "../form";
import { newRow } from "../form";
import { ClearButton, VariableInput } from "../picker/variable-input";
import type { FieldProps } from "./field-props";

/** On a phone, the name and the value stand below each other. */
const ROW =
  "grid-cols-[minmax(0,1fr)_auto] gap-1.5 sm:grid-cols-[minmax(0,0.84fr)_minmax(0,1.15fr)_auto]";

const PhoneLabel = ({ children }: { children: ReactNode }) => (
  <span aria-hidden className="block text-muted-foreground text-xs sm:hidden">
    {children}
  </span>
);

/** Names with a value each, such as the headers of a web request. */
export const NameAndValueField = ({
  setting,
  value,
  onChange,
  control,
}: FieldProps<Row[]>) => (
  <Rows
    control={control}
    title={setting.schema.title ?? ""}
    rows={value}
    onChange={onChange}
  />
);

export function Rows({
  control,
  title,
  rows,
  onChange,
}: {
  control: FieldProps["control"];
  title: string;
  rows: Row[];
  onChange: (rows: Row[]) => void;
}) {
  const change = (key: string, change: Partial<Row>) =>
    onChange(
      rows.map((row) => (row.key === key ? { ...row, ...change } : row)),
    );
  return (
    // biome-ignore lint/a11y/useSemanticElements: a fieldset has a look of its own
    <div role="group" {...control} aria-label={title} className="space-y-2">
      {rows.length > 0 ? (
        <div
          aria-hidden
          className={cn(ROW, "hidden text-muted-foreground text-xs sm:grid")}
        >
          <span>Name</span>
          <span>Value</span>
          <span className="w-9" />
        </div>
      ) : null}
      {rows.map(({ key, name, value }, index) => (
        <div
          key={key}
          className={cn(
            ROW,
            "grid rounded-lg border p-2.5 sm:rounded-none sm:border-0 sm:p-0",
          )}
        >
          <div className="space-y-1">
            <PhoneLabel>Name</PhoneLabel>
            <div className="relative">
              <Input
                className={cn(name !== "" && "pr-9")}
                placeholder="Name"
                aria-label={`${title}: name ${index + 1}`}
                autoComplete="off"
                value={name}
                onChange={(event) => change(key, { name: event.target.value })}
              />
              {name === "" ? null : (
                <ClearButton
                  isInline
                  onClear={() => change(key, { name: "" })}
                />
              )}
            </div>
          </div>
          <div className="col-start-1 space-y-1 sm:col-start-2">
            <PhoneLabel>Value</PhoneLabel>
            <VariableInput
              button="narrow"
              placeholder="Value"
              aria-label={`${title}: value ${index + 1}`}
              value={value}
              // It is a text from now on, whatever was saved before.
              onChange={(value) => change(key, { value, saved: undefined })}
            />
          </div>
          <Button
            type="button"
            variant="ghost"
            size="icon"
            className="col-start-2 row-start-1 self-end text-muted-foreground sm:col-start-3 sm:self-center"
            aria-label={`${title}: remove ${name || index + 1}`}
            onClick={() => onChange(rows.filter((row) => row.key !== key))}
          >
            <Trash2 className="size-4" />
          </Button>
        </div>
      ))}
      <Button
        type="button"
        variant="outline"
        size="sm"
        className="w-full"
        aria-label={`${title}: add`}
        onClick={() => onChange([...rows, newRow()])}
      >
        <Plus className="size-4" />
        Add row
      </Button>
    </div>
  );
}
