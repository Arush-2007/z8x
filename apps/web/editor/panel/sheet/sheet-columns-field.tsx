"use client";

import { Trash2, Wand2 } from "lucide-react";
import { type ReactNode, useId, useRef, useState } from "react";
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
import type { FieldProps } from "../fields/field-props";
import type { Row } from "../form";
import { usePanel } from "../panel-context";
import { VariableInput } from "../picker/variable-input";
import { SideContext } from "../side-panel";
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
  const onEscape = useRef<(() => void) | null>(null);
  const [isOpen, setIsOpen] = useState(false);
  const columns = useSheet().seen?.columns ?? [];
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
          : "Pick a spreadsheet and tab to load its columns."}
      </p>
    );
  }
  return (
    <div className="space-y-2">
      <div className="flex items-center justify-between gap-3">
        <p className="text-muted-foreground text-sm">
          {filled.length} of {columns.length} mapped
        </p>
        <Button
          {...control}
          type="button"
          variant="outline"
          size="sm"
          aria-label={`${title}: configure columns`}
          onClick={() => setIsOpen(true)}
        >
          Configure columns
        </Button>
      </div>
      {missing.length > 0 ? (
        <p className="break-words text-destructive text-sm">
          Not in the tab: {missing.map(({ name }) => `“${name}”`).join(", ")}
        </p>
      ) : null}
      <Dialog open={isOpen} onOpenChange={setIsOpen}>
        <DialogContent
          className="column-frame max-h-[80vh] sm:max-w-3xl"
          onEscapeKeyDown={(event) => {
            if (onEscape.current) {
              event.preventDefault();
              onEscape.current();
            }
          }}
        >
          <DialogHeader>
            <DialogTitle>{title}</DialogTitle>
            <DialogDescription>{description}</DialogDescription>
          </DialogHeader>
          <ColumnFields onEscape={onEscape}>
            <div className="flex items-center justify-between gap-3">
              <p className="text-muted-foreground text-xs">
                Match each column to a value or an upstream field.
              </p>
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={() => onChange(matchByName(columns, value, sources))}
              >
                <Wand2 className="mr-1.5 size-3.5" />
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
            <div className="mt-6 flex justify-end">
              <Button type="button" onClick={() => setIsOpen(false)}>
                Done
              </Button>
            </div>
          </ColumnFields>
        </DialogContent>
      </Dialog>
    </div>
  );
}

function ColumnFields({
  children,
  onEscape,
}: {
  children: ReactNode;
  onEscape: React.RefObject<(() => void) | null>;
}) {
  const [host, setHost] = useState<HTMLDivElement | null>(null);
  return (
    <SideContext value={{ host, onEscape }}>
      <div className="space-y-3">{children}</div>
      <div ref={setHost} className="step-sides empty:hidden" />
    </SideContext>
  );
}

const ROW = "grid grid-cols-[minmax(0,1fr)_minmax(0,1.6fr)] items-center gap-3";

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
  return (
    <div className={ROW}>
      <LongText label="Column" whole={name} className="text-sm">
        <Label
          id={`${id}-label`}
          htmlFor={id}
          className="inline leading-normal"
        >
          {name}
        </Label>
      </LongText>
      <VariableInput
        id={id}
        placeholder="Type a value or insert a field"
        value={value}
        onChange={onChange}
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
      className="space-y-2 rounded-md border border-destructive/50 p-3"
    >
      <p className="break-words text-sm">
        The tab has no column “{name}”. Its value is{" "}
        <span className="break-all font-mono text-xs">{value}</span>
      </p>
      <div className="flex items-center gap-2">
        <Select
          value=""
          onValueChange={(column) => column !== "" && onMove(column)}
        >
          <SelectTrigger
            className="w-full"
            aria-label={`New column for ${name}`}
          >
            <SelectValue placeholder="Put it into another column" />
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
          variant="ghost"
          size="icon"
          onClick={onRemove}
          aria-label={`Remove ${name}`}
        >
          <Trash2 className="size-4" />
        </Button>
      </div>
    </div>
  );
}
