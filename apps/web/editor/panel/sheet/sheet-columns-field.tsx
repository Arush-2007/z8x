"use client";

import { Circle, CircleCheck, Sparkles } from "lucide-react";
import { useId, useState } from "react";
import { LongText } from "../../../components/long-text";
import { Button } from "../../../components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "../../../components/ui/dialog";
import { Label } from "../../../components/ui/label";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "../../../components/ui/select";
import { cn } from "../../../lib/utils";
import type { FieldProps } from "../fields/field-props";
import type { Row } from "../form";
import { ProblemLine } from "../message";
import { usePanel } from "../panel-context";
import { VariableInput } from "../picker/variable-input";
import {
  isFilled,
  matchByName,
  matchColumns,
  withColumn,
} from "./match-columns";
import { useSheet } from "./sheet-context";

/** What goes into each column of the chosen tab, in a wide window of its own. */
export function SheetColumnsField({
  setting,
  value,
  onChange,
  control,
}: FieldProps<Row[]>) {
  const [isOpen, setIsOpen] = useState(false);
  /** What Cancel brings back. */
  const [before, setBefore] = useState(value);
  const { seen, isReading } = useSheet();
  const columns = seen?.columns ?? [];
  const { sources } = usePanel();
  const { title = "", description } = setting.schema;
  const matched = matchColumns(columns, value);
  const filled = matched.columns.filter(({ row }) => row && isFilled(row));
  const { missing } = matched;

  if (columns.length === 0) {
    return (
      <p id={control.id} className="text-muted-foreground text-sm">
        {missing.length > 0
          ? `${missing.length} filled in. Reload the columns to change them.`
          : "They show here once the columns of the tab are read."}
      </p>
    );
  }
  const mapped = `${filled.length} of ${columns.length} mapped`;
  return (
    <div className="space-y-2">
      <div
        className={cn(
          "flex items-center justify-between gap-3 rounded-xl border p-3.5",
          missing.length > 0 && "border-destructive",
        )}
      >
        <div className="min-w-0 space-y-2">
          <p className="font-medium text-sm">{mapped}</p>
          <div aria-hidden className="flex flex-wrap gap-1">
            {matched.columns.map(({ name, row }) => (
              <span
                key={name}
                className={cn(
                  "h-1 rounded-full",
                  columns.length > 8 ? "w-2.5" : "w-6",
                  row && isFilled(row) ? "bg-primary" : "bg-border",
                )}
              />
            ))}
          </div>
        </div>
        <Button
          {...control}
          type="button"
          variant="outline"
          aria-label={`${title}: configure columns`}
          // The names may still change.
          disabled={isReading}
          onClick={() => {
            setBefore(value);
            setIsOpen(true);
          }}
        >
          Configure columns
        </Button>
      </div>
      {missing.length > 0 ? (
        <ProblemLine>
          {missing.map(({ name }) => `“${name}”`).join(", ")}{" "}
          {missing.length === 1
            ? "is missing from this tab. Choose a replacement in Configure columns."
            : "are missing from this tab. Choose replacements in Configure columns."}
        </ProblemLine>
      ) : null}
      <Dialog open={isOpen} onOpenChange={setIsOpen}>
        <DialogContent className="max-h-[80vh] sm:max-w-3xl">
          <DialogHeader>
            <DialogTitle>{title}</DialogTitle>
            <DialogDescription>{description}</DialogDescription>
          </DialogHeader>
          <div className="mt-2 space-y-4">
            <div className="flex items-center justify-between gap-3">
              <p className="font-medium text-sm">{mapped}</p>
              <Button
                type="button"
                variant="outline"
                onClick={() => onChange(matchByName(columns, value, sources))}
              >
                <Sparkles className="size-4" />
                Auto-map by name
              </Button>
            </div>
            {missing.map((row) => (
              <MissingColumn
                key={row.key}
                row={row}
                free={matched.columns.flatMap(({ name, row }) =>
                  row && isFilled(row) ? [] : name,
                )}
                onMove={(name) =>
                  onChange(
                    withColumn(
                      columns,
                      value.filter((other) => other !== row),
                      name,
                      row.value,
                    ),
                  )
                }
                onRemove={() =>
                  onChange(value.filter((other) => other !== row))
                }
              />
            ))}
            <div className="space-y-3 border-b pb-5">
              <div
                className={cn(
                  ROW,
                  "border-b pb-2 font-medium text-muted-foreground text-xs",
                )}
              >
                <span className="wrap-anywhere">
                  Column{seen?.tab ? ` in ${seen.tab}` : ""}
                </span>
                <span>Value or field from an earlier step</span>
              </div>
              {matched.columns.map(({ name, row }) => (
                <Column
                  key={name}
                  name={name}
                  value={row?.value ?? ""}
                  onChange={(text) =>
                    onChange(withColumn(columns, value, name, text))
                  }
                />
              ))}
            </div>
          </div>
          <div className="mt-4 flex justify-end gap-3">
            <Button
              type="button"
              variant="outline"
              onClick={() => {
                onChange(before);
                setIsOpen(false);
              }}
            >
              Cancel
            </Button>
            <Button type="button" onClick={() => setIsOpen(false)}>
              Done
            </Button>
          </div>
        </DialogContent>
      </Dialog>
    </div>
  );
}

const ROW =
  "grid grid-cols-[minmax(0,1fr)] items-center gap-x-3 gap-y-1.5 sm:grid-cols-[minmax(0,1fr)_minmax(0,2.2fr)]";

function Column({
  name,
  value,
  onChange,
}: {
  name: string;
  value: string;
  onChange: (value: string) => void;
}) {
  const id = useId();
  const isMapped = value.trim() !== "";
  const Icon = isMapped ? CircleCheck : Circle;
  return (
    <div className={ROW}>
      <div className="flex min-w-0 items-center gap-2.5">
        <Icon
          aria-hidden
          className={cn(
            "size-4 shrink-0",
            isMapped
              ? "text-green-700 dark:text-green-400"
              : "text-muted-foreground/60",
          )}
        />
        <LongText label="Column" whole={name} className="text-sm">
          <Label htmlFor={id} className="inline leading-normal">
            {name}
          </Label>
        </LongText>
      </div>
      <VariableInput
        id={id}
        placeholder="Type a value or insert a field"
        value={value}
        onChange={onChange}
        button="wide"
      />
    </div>
  );
}

/** Its value is kept, so that it can go to the column's new name. */
function MissingColumn({
  row: { name, value },
  free,
  onMove,
  onRemove,
}: {
  row: Row;
  /** The columns without a value. */
  free: string[];
  onMove: (column: string) => void;
  onRemove: () => void;
}) {
  return (
    // biome-ignore lint/a11y/useSemanticElements: a fieldset has a look of its own
    <div
      role="group"
      aria-label={`${name} (not found)`}
      className="space-y-2 rounded-lg bg-red-500/10 p-3"
    >
      <ProblemLine>
        {name} (not found) · Choose where to put “{value}”.
      </ProblemLine>
      <div className="flex items-center justify-between gap-3">
        <Select
          value=""
          onValueChange={(column) => column !== "" && onMove(column)}
        >
          <SelectTrigger
            className="w-full max-w-80"
            aria-label={`New column for ${name}`}
          >
            <SelectValue placeholder="Choose a replacement column" />
          </SelectTrigger>
          <SelectContent>
            {free.map((column) => (
              <SelectItem key={column} value={column}>
                {column}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
        <Button
          type="button"
          variant="link"
          onClick={onRemove}
          aria-label={`Remove mapping of ${name}`}
        >
          Remove mapping
        </Button>
      </div>
    </div>
  );
}
