"use client";

import { Trash2 } from "lucide-react";
import { useState } from "react";
import { Button } from "../../../components/ui/button";
import { Input } from "../../../components/ui/input";
import type { Row } from "../form";
import { ProblemLine } from "../message";
import { VariableInput } from "../picker/variable-input";
import { isShortName } from "./short-names";

/**
 * The values that a formula or code uses, by name. Each pick adds one, so the
 * person never has to make this list.
 */
export function ValuesList({
  title,
  values,
  onChange,
  onRename,
}: {
  title: string;
  values: Row[];
  onChange: (values: Row[]) => void;
  /** Also changes the name where it is used. */
  onRename: (row: Row, name: string) => void;
}) {
  if (values.length === 0) return null;
  return (
    // biome-ignore lint/a11y/useSemanticElements: a fieldset has a look of its own
    <div
      role="group"
      aria-label={title}
      className="space-y-2.5 rounded-md border bg-muted/30 p-3"
    >
      <p className="font-medium text-muted-foreground text-xs">{title}</p>
      {values.map((row) => (
        <div key={row.key} className="flex items-start gap-2">
          <ValueName
            // Starts again when the name is changed from outside.
            key={row.name}
            name={row.name}
            otherNames={values.filter((v) => v !== row).map((v) => v.name)}
            onRename={(name) => onRename(row, name)}
          />
          <div className="min-w-0 flex-1">
            <VariableInput
              aria-label={`Value of ${row.name}`}
              button="small"
              className="h-8 font-mono text-xs md:text-xs"
              value={row.value}
              onChange={(value) =>
                onChange(
                  values.map((v) =>
                    v === row ? { ...v, value, saved: undefined } : v,
                  ),
                )
              }
            />
          </div>
          <Button
            type="button"
            variant="ghost"
            size="icon-sm"
            aria-label={`Remove ${row.name}`}
            onClick={() => onChange(values.filter((v) => v !== row))}
          >
            <Trash2 className="size-4" />
          </Button>
        </div>
      ))}
    </div>
  );
}

function ValueName({
  name,
  otherNames,
  onRename,
}: {
  name: string;
  otherNames: string[];
  onRename: (name: string) => void;
}) {
  const [typed, setTyped] = useState(name);
  const problem =
    typed === name
      ? null
      : !isShortName(typed)
        ? "Use letters, digits and _, starting with a letter."
        : otherNames.includes(typed)
          ? "Another value has this name."
          : null;
  // Only when the person is done, or half a name would be written everywhere.
  const finish = () => {
    if (problem) setTyped(name);
    else if (typed !== name) onRename(typed);
  };
  return (
    <div className="w-32 shrink-0">
      <Input
        aria-label={`Name of ${name}`}
        aria-invalid={problem !== null}
        className="h-8 font-mono text-xs md:text-xs"
        autoComplete="off"
        spellCheck={false}
        value={typed}
        onChange={(event) => setTyped(event.target.value.trim())}
        onBlur={finish}
        onKeyDown={(event) => {
          if (event.key !== "Enter") return;
          event.preventDefault();
          if (!problem) finish();
        }}
      />
      {problem ? (
        <div className="mt-1">
          <ProblemLine>{problem}</ProblemLine>
        </div>
      ) : null}
    </div>
  );
}
