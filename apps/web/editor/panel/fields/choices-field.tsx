"use client";

import { CheckIcon } from "lucide-react";
import type { FieldProps } from "./field-props";

/** Any number of a few options. Each is a button that stays pressed. */
export function ChoicesField({
  setting: { schema, field },
  value,
  onChange,
  control: { disabled, ...control },
}: FieldProps<string[]>) {
  const names = field.kind === "choices" ? field.names : {};
  return (
    // biome-ignore lint/a11y/useSemanticElements: a fieldset has a look of its own
    <div
      role="group"
      {...control}
      aria-label={schema.title}
      className="flex flex-wrap gap-1.5"
    >
      {Object.entries(names).map(([option, name]) => {
        const isChosen = value.includes(option);
        return (
          <button
            key={option}
            type="button"
            disabled={disabled}
            aria-pressed={isChosen}
            onClick={() =>
              onChange(
                isChosen
                  ? value.filter((one) => one !== option)
                  : [...value, option],
              )
            }
            className="flex min-h-8 cursor-pointer items-center gap-1.5 rounded-lg border bg-card px-2.5 py-1 text-[13px] outline-none transition-colors hover:bg-accent focus-visible:ring-[3px] focus-visible:ring-ring/50 disabled:opacity-50 aria-pressed:border-primary aria-pressed:bg-primary/10 aria-pressed:text-primary max-sm:min-h-9"
          >
            {isChosen ? <CheckIcon aria-hidden className="size-3.5" /> : null}
            {name}
          </button>
        );
      })}
    </div>
  );
}
