"use client";

import { Label } from "../../../components/ui/label";
import { RadioGroup, RadioGroupItem } from "../../../components/ui/radio-group";
import type { JsonValue } from "../form";
import { VariableTextarea } from "../picker/variable-input";
import type { FieldProps } from "./field-props";
import { Rows } from "./rows-field";

/**
 * Any JSON, as fields or as one text. Only in fields is a value from an earlier
 * step certain to stay a value: in a text, it could add fields of its own.
 */
export function JsonField({
  setting: { schema, field },
  value,
  onChange,
  control,
}: FieldProps<JsonValue>) {
  const { mode, rows, text, isData } = value;
  return (
    <div className="space-y-3">
      <RadioGroup
        value={mode}
        onValueChange={(mode) =>
          onChange({ ...value, mode: mode as JsonValue["mode"] })
        }
        aria-label={`${schema.title}: how to write it`}
        className="flex gap-4"
      >
        <Label className="flex items-center gap-2 font-normal">
          <RadioGroupItem value="fields" /> Fields
        </Label>
        <Label className="flex items-center gap-2 font-normal">
          <RadioGroupItem value="text" /> Text
        </Label>
      </RadioGroup>
      {mode === "fields" ? (
        <Rows
          control={control}
          title={schema.title ?? ""}
          rows={rows}
          onChange={(rows) => onChange({ ...value, rows })}
        />
      ) : (
        <VariableTextarea
          {...control}
          placeholder={field.placeholder}
          className="min-h-[120px] font-mono text-sm"
          value={text}
          onChange={(text) => onChange({ ...value, text })}
        />
      )}
      {mode === "text" && !isData ? (
        <p className="text-muted-foreground text-sm">
          A value from a previous node is put into this text as it is, so it can
          change the text around it. Use fields for anything a stranger typed.
        </p>
      ) : null}
    </div>
  );
}
