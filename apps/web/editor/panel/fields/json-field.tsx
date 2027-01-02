"use client";

import { useState } from "react";
import { Label } from "../../../components/ui/label";
import { RadioGroup, RadioGroupItem } from "../../../components/ui/radio-group";
import { inMode, type JsonValue, withText } from "../form";
import { Help, HelpButton } from "../help";
import { JsonText } from "../picker/variable-input";
import type { FieldProps } from "./field-props";
import { Rows } from "./rows-field";

const AS_TEXT =
  "A value from a previous node is put into this text as it is, so it can change the text around it. Use fields for anything a stranger typed.";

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
  const [refusal, setRefusal] = useState<string | null>(null);
  const change = (next: JsonValue) => {
    setRefusal(null);
    onChange(next);
  };
  const show = (wanted: JsonValue["mode"]) => {
    const next = inMode(value, wanted);
    if (next) return change(next);
    setRefusal(
      wanted === "fields"
        ? "Fields can only show simple names and values. Change or clear this text first."
        : "Give each value a name of its own first.",
    );
  };
  return (
    <div className="space-y-3">
      <RadioGroup
        value={mode}
        onValueChange={(mode) => show(mode as JsonValue["mode"])}
        aria-label={`${schema.title}: how to write it`}
        className="flex gap-4"
      >
        <Label className="flex items-center gap-2 font-normal">
          <RadioGroupItem value="fields" /> Fields
        </Label>
        <Label className="flex items-center gap-2 font-normal">
          <RadioGroupItem value="text" /> Text
        </Label>
        {mode === "text" && !isData ? (
          <HelpButton name="writing it as text" text={AS_TEXT} />
        ) : null}
      </RadioGroup>
      {refusal ? (
        <p role="alert" className="text-destructive text-sm">
          {refusal}
        </p>
      ) : null}
      {mode === "fields" ? (
        <Rows
          control={control}
          title={schema.title ?? ""}
          rows={rows}
          onChange={(rows) => change({ ...value, rows })}
        />
      ) : (
        <Help
          id={`${control.id}-as-text`}
          text={isData ? undefined : AS_TEXT}
          className="grid gap-1.5"
        >
          <JsonText
            {...control}
            aria-describedby={
              [!isData && `${control.id}-as-text`, control["aria-describedby"]]
                .filter(Boolean)
                .join(" ") || undefined
            }
            placeholder={field.placeholder}
            className="min-h-[120px] font-mono text-sm"
            value={text}
            onChange={(text) => change(withText(value, text))}
          />
        </Help>
      )}
    </div>
  );
}
