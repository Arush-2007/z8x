"use client";

import { findColumn, letterOf, notFound } from "@z8x/core/columns";
import { CircleAlert, Hash, Plus, RefreshCw, X } from "lucide-react";
import { type ReactNode, useId, useState } from "react";
import { LongText } from "../../../components/long-text";
import { Button } from "../../../components/ui/button";
import { Label } from "../../../components/ui/label";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "../../../components/ui/select";
import { cn } from "../../../lib/utils";
import { useBeside } from "../beside";
import type { FieldProps } from "../fields/field-props";
import { type FormValue, newRow, type Row } from "../form";
import { ShownText } from "../picker/shown-text";
import { VariableInput } from "../picker/variable-input";
import { PopUp } from "../pop-up";
import { cardOf, useSide } from "../side-panel";
import { AutoMap } from "./auto-map";
import { columnsBeside, withCreated } from "./columns-beside";
import {
  isFilled,
  matchColumns,
  withColumn,
  withFields,
} from "./match-columns";
import { useSheet } from "./sheet-context";
import { ColumnSelect } from "./sheet-fields";

/** What goes into the columns of the chosen tab. */
export function SheetColumnsField(props: FieldProps<Row[]>) {
  const beside = useBeside();
  const { field } = props.setting;
  if (field.kind !== "sheet-columns") return null;
  const about = columnsBeside(field, beside);
  return about.someOnly ? (
    <SomeColumns {...props} title={about.someOnly.title} />
  ) : (
    <EveryColumn
      {...props}
      numbered={about.numbered}
      created={about.created}
      newSetting={field.newSetting}
      numberedCard={
        beside.settings.find(({ name }) => name === field.numberedSetting)
          ?.field.card
      }
    />
  );
}

const PLACEHOLDER = "Enter a value";
const AUTO_MAP = "auto-map";

const Heading = ({
  id,
  isWrong,
  children,
  more,
}: {
  id: string;
  isWrong: boolean;
  children: ReactNode;
  more?: ReactNode;
}) => (
  <div className="flex min-h-8 items-center gap-3">
    <h3
      id={`${id}-label`}
      className={cn("font-semibold", isWrong && "text-destructive")}
    >
      {children}
    </h3>
    {more}
  </div>
);

/** Only the columns that a person adds. The others stay as they are. */
function SomeColumns({
  title,
  value,
  onChange,
  control,
}: FieldProps<Row[]> & { title: string }) {
  // One is there to begin with.
  const [first] = useState(newRow);
  const rows = value.length > 0 ? value : [first];
  const change = (row: Row, change: Partial<Row>) =>
    onChange(
      rows.map((one) =>
        one === row ? { ...row, ...change, saved: undefined } : one,
      ),
    );
  return (
    // biome-ignore lint/a11y/useSemanticElements: a fieldset has a look of its own
    <div
      role="group"
      {...control}
      aria-labelledby={`${control.id}-label`}
      className="space-y-2"
    >
      <Heading id={control.id} isWrong={control["aria-invalid"]}>
        {title}
      </Heading>
      {rows.map((row, index) => (
        <div key={row.key} className="some-columns">
          <ColumnSelect
            value={row.name}
            placeholder="Column"
            control={{ "aria-label": `Column to update ${index + 1}` }}
            onChange={(name) => change(row, { name })}
          />
          <VariableInput
            aria-label={row.name || `Value ${index + 1}`}
            placeholder={PLACEHOLDER}
            value={row.value}
            onChange={(value) => change(row, { value })}
          />
          {rows.length > 1 ? (
            <Button
              type="button"
              variant="ghost"
              size="icon"
              className="mt-1 size-8"
              aria-label={`Remove ${row.name || `column ${index + 1}`}`}
              onClick={() => onChange(rows.filter((one) => one !== row))}
            >
              <X />
            </Button>
          ) : null}
        </div>
      ))}
      <Button
        type="button"
        variant="link"
        className="add-button"
        onClick={() => onChange([...rows, newRow()])}
      >
        <Plus className="size-4" />
        Add column
      </Button>
    </div>
  );
}

/** Every column of the tab in its own order, and those that the step adds to it. */
function EveryColumn({
  setting,
  value,
  onChange,
  control,
  numbered,
  created,
  newSetting,
  numberedCard,
}: FieldProps<Row[]> & {
  numbered: string[];
  created: string[] | null;
  newSetting: string | undefined;
  numberedCard: string | undefined;
}) {
  const { form, onChange: changeForm } = useBeside();
  const { opened, open } = useSide();
  const { seen, isReading, reload } = useSheet();
  const now = seen?.columns ?? null;
  // Until other columns are there, the last ones stay in sight, out of reach.
  const [last, setLast] = useState(now);
  if (now && now !== last) setLast(now);
  const isLoading = isReading && seen !== null && now === null;
  const inTab = now ?? (isLoading ? last : null) ?? [];
  const columns = withCreated(inTab, created);
  const matched = matchColumns(columns, value);
  const { missing } = matched;
  const isNumbered = (name: string) => findColumn(numbered, name) !== -1;
  const filled = matched.columns.filter(
    ({ name, row }) => isNumbered(name) || (row && isFilled(row)),
  );
  /** Changes the values together with the columns that the step adds. */
  const change = (rows: Row[], names: string[]) => {
    if (newSetting === undefined) return onChange(rows);
    const values: Record<string, FormValue> = {
      ...form.values,
      [setting.name]: rows,
    };
    changeForm(
      { values, hidden: { ...form.hidden, [newSetting]: names } },
      setting.name,
    );
  };
  return (
    // biome-ignore lint/a11y/useSemanticElements: a fieldset has a look of its own
    <div
      role="group"
      {...control}
      aria-labelledby={`${control.id}-label`}
      className="space-y-2"
    >
      <Heading
        id={control.id}
        isWrong={control["aria-invalid"]}
        more={
          inTab.length === 0 ? null : (
            <>
              <span className="text-[13px] text-muted-foreground">
                {filled.length} of {columns.length}
              </span>
              <Button
                type="button"
                variant="ghost"
                size="icon"
                className="ml-auto size-8 text-muted-foreground"
                aria-label="Reload columns"
                title="Reload columns"
                disabled={isReading}
                onClick={reload}
              >
                <RefreshCw className={cn(isReading && "animate-spin")} />
              </Button>
              <Button
                type="button"
                variant="link"
                className="h-8 rounded-none border-l px-0 pl-3 font-normal"
                onClick={() => open(opened === AUTO_MAP ? null : AUTO_MAP)}
              >
                Auto-map
              </Button>
            </>
          )
        }
      >
        {setting.schema.title}
      </Heading>
      {inTab.length === 0 ? (
        <p className="text-muted-foreground text-sm">
          {missing.length > 0
            ? `${missing.length} filled in. Reload the columns to change them.`
            : "Pick a spreadsheet and tab to load its columns."}
        </p>
      ) : (
        <div
          className={cn("space-y-2", isLoading && "opacity-50")}
          inert={isLoading}
        >
          {missing.map((row) => (
            <MissingColumn
              key={row.key}
              row={row}
              free={matched.columns.flatMap(({ name, row }) =>
                (row && isFilled(row)) || isNumbered(name) ? [] : name,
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
              onRemove={() => onChange(value.filter((other) => other !== row))}
            />
          ))}
          {matched.columns.map(({ name, row }, index) => (
            <Column
              key={name}
              letter={letterOf(index)}
              name={name}
              onRemove={
                index < inTab.length
                  ? undefined
                  : () =>
                      change(
                        value.filter((other) => other !== row),
                        (created ?? []).filter((one) => one !== name),
                      )
              }
            >
              {(id) =>
                isNumbered(name) && !(row && isFilled(row)) ? (
                  <div className="auto-number">
                    <span className="number-chip">
                      <Hash className="size-3.5" /> Auto-number
                    </span>
                    {numberedCard ? (
                      <Button
                        type="button"
                        variant="link"
                        className="h-auto p-0 font-normal"
                        aria-label={`Edit the number in ${name}`}
                        onClick={() => open(cardOf(numberedCard))}
                      >
                        Edit
                      </Button>
                    ) : null}
                  </div>
                ) : (
                  <VariableInput
                    id={id}
                    placeholder={PLACEHOLDER}
                    value={row?.value ?? ""}
                    onChange={(text) =>
                      onChange(withColumn(columns, value, name, text))
                    }
                  />
                )
              }
            </Column>
          ))}
        </div>
      )}
      {opened === AUTO_MAP ? (
        <AutoMap
          columns={columns}
          rows={value}
          taken={numbered}
          canCreate={newSetting !== undefined}
          onClose={() => open(null)}
          onApply={(matches, fields) => {
            const names = fields.map(({ label }) => label.trim());
            const all = [...columns, ...names];
            change(
              withFields(all, value, [
                ...matches,
                ...fields.map((field) => ({
                  column: field.label.trim(),
                  field,
                })),
              ]),
              [...(created ?? []), ...names],
            );
            open(null);
          }}
        />
      ) : null}
    </div>
  );
}

function Column({
  letter,
  name,
  onRemove,
  children,
}: {
  letter: string;
  name: string;
  /** Only for a column that the step adds to the tab. */
  onRemove?: () => void;
  children: (id: string) => ReactNode;
}) {
  const id = useId();
  return (
    <div className="sheet-column">
      <span aria-hidden className="column-letter">
        {letter}
      </span>
      <div className="min-w-0">
        <LongText label="Column" whole={name} className="text-sm">
          <Label
            id={`${id}-label`}
            htmlFor={id}
            className="inline font-normal leading-normal"
          >
            {name}
          </Label>
        </LongText>
        {onRemove ? (
          <span className="flex items-center gap-2 text-emerald-700 text-xs dark:text-emerald-300">
            New column
            <button
              type="button"
              className="text-muted-foreground underline hover:text-destructive"
              aria-label={`Remove the new column ${name}`}
              onClick={onRemove}
            >
              Remove
            </button>
          </span>
        ) : null}
      </div>
      {children(id)}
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
  const problem = notFound(name, useSheet().headingRow);
  return (
    // biome-ignore lint/a11y/useSemanticElements: a fieldset has a look of its own
    <div
      role="group"
      aria-label={`${name} (not found)`}
      className="missing-column"
      data-problem={problem}
    >
      <PopUp problem={problem} />
      <span className="wrap-anywhere flex items-center gap-2 text-destructive text-sm">
        <CircleAlert aria-hidden className="size-4 shrink-0" />
        {name} missing
      </span>
      <span className="wrap-anywhere min-w-0 text-sm">
        <ShownText>{value}</ShownText>
      </span>
      <span className="flex items-center gap-3">
        <Select
          value=""
          onValueChange={(column) => column !== "" && onMove(column)}
        >
          <SelectTrigger
            className="reassign"
            aria-label={`New column for ${name}`}
          >
            <SelectValue placeholder="Reassign" />
          </SelectTrigger>
          <SelectContent>
            {free.length === 0 ? (
              <SelectItem value="none" disabled>
                Every column has a value
              </SelectItem>
            ) : null}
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
          className="h-auto p-0 font-normal text-destructive"
          onClick={onRemove}
          aria-label={`Remove ${name}`}
        >
          Remove
        </Button>
      </span>
    </div>
  );
}
