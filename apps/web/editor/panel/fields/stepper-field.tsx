"use client";

import { Minus, Plus } from "lucide-react";
import { Button } from "../../../components/ui/button";
import { Input } from "../../../components/ui/input";
import type { Setting } from "../form";
import type { FieldProps } from "./field-props";

/** A whole number. It can be typed too, because row 40 is many clicks away. */
export const StepperField = ({
  setting,
  value,
  onChange,
  control,
}: FieldProps<string>) => {
  const { least, most } = limitsOf(setting);
  const number = Number(value);
  const isNumber = value.trim() !== "" && Number.isInteger(number);
  const title = setting.schema.title?.toLowerCase();
  const step = (by: 1 | -1) =>
    onChange(
      String(isNumber ? Math.min(most, Math.max(least, number + by)) : least),
    );
  return (
    <div className="stepper" data-invalid={control["aria-invalid"]}>
      <Button
        type="button"
        variant="ghost"
        size="icon"
        aria-label={`Lower ${title}`}
        disabled={isNumber && number <= least}
        onClick={() => step(-1)}
      >
        <Minus />
      </Button>
      <Input
        {...control}
        inputMode="numeric"
        autoComplete="off"
        value={value}
        onChange={(event) => onChange(event.target.value)}
      />
      <Button
        type="button"
        variant="ghost"
        size="icon"
        aria-label={`Higher ${title}`}
        disabled={isNumber && number >= most}
        onClick={() => step(1)}
      >
        <Plus />
      </Button>
    </div>
  );
};

const limitsOf = ({ schema }: Setting) => ({
  least: Number(schema.minimum ?? 0),
  most: Number(schema.maximum ?? Number.MAX_SAFE_INTEGER),
});
