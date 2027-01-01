"use client";

import { Plus, Trash2 } from "lucide-react";
import { Button } from "../../../components/ui/button";
import { Input } from "../../../components/ui/input";
import type { Row } from "../form";
import { newRow } from "../form";
import { VariableInput } from "../picker/variable-input";
import type { FieldProps } from "./field-props";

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
      {rows.map(({ key, name, value }, index) => (
        <div key={key} className="step-pair flex items-center gap-2">
          <Input
            className="w-2/5"
            placeholder="Name"
            aria-label={`${title}: name ${index + 1}`}
            autoComplete="off"
            value={name}
            onChange={(event) => change(key, { name: event.target.value })}
          />
          <div className="min-w-0 flex-1">
            <VariableInput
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
        Add
      </Button>
    </div>
  );
}
