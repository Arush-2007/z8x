"use client";

import { findColumn, notFound } from "@z8x/core/columns";
import {
  ChevronDownIcon,
  FileSpreadsheetIcon,
  Loader2Icon,
  Table2Icon,
} from "lucide-react";
import { useId } from "react";
import { Button } from "../../../components/ui/button";
import { Input } from "../../../components/ui/input";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectSeparator,
  SelectTrigger,
  SelectValue,
} from "../../../components/ui/select";
import { cn } from "../../../lib/utils";
import type { FieldProps } from "../fields/field-props";
import { Messages } from "../message";
import { usePanel } from "../panel-context";
import { PopUp } from "../pop-up";
import { useSheet } from "./sheet-context";

/** Opens Google's own window for choosing a spreadsheet. */
export function GoogleSheetField({
  setting,
  value,
  control,
}: FieldProps<string>) {
  const { seen, isChoosing, problem, isOtherAccount, choose } = useSheet();
  const email = usePanel().account?.chosen?.accountName;
  const name = value === "" ? "" : seen?.spreadsheet || value;
  return (
    <div className="space-y-2" data-problem={problem ?? undefined}>
      <PopUp problem={problem} />
      <Button
        {...control}
        type="button"
        variant="outline"
        aria-invalid={problem !== null || control["aria-invalid"]}
        aria-label={`${setting.schema.title}: ${name || "none chosen"}`}
        disabled={isChoosing}
        onClick={choose}
        className={cn(
          "h-auto min-h-9 w-full justify-between whitespace-normal rounded-xl px-3 text-left font-normal",
          !name && "text-muted-foreground",
        )}
      >
        {isChoosing ? (
          <Loader2Icon className="size-4 animate-spin" />
        ) : (
          <FileSpreadsheetIcon className="size-4 text-emerald-600 dark:text-emerald-400" />
        )}
        <span className="wrap-anywhere min-w-0 flex-1">
          {name || "Select a spreadsheet"}
        </span>
        <ChevronDownIcon className="size-4 opacity-50" />
      </Button>
      {problem ? (
        <p role="alert" className="sr-only">
          {problem}
        </p>
      ) : null}
      {isOtherAccount && value !== "" ? (
        <p className="break-words rounded-md border border-destructive/50 p-3 text-sm">
          Another account chose this spreadsheet. The step can open only what is
          chosen with its own account{email ? `, ${email}` : ""}. Choose the
          spreadsheet again.
        </p>
      ) : null}
    </div>
  );
}

/** Not a tab's id, which is a number. */
const RELOAD = "reload";

/** The tabs of the chosen spreadsheet. */
export function SheetTabField({ value, control }: FieldProps<string>) {
  const sheet = useSheet();
  const { seen, tabs, isReading, isChoosing } = sheet;
  const chosen =
    value === "" ? [] : [{ id: value, name: seen?.tab || `Tab ${value}` }];
  // One that is gone stays in the list, or nobody would see what was chosen.
  const isListed = tabs?.some(({ id }) => id === value);
  const shown = isListed ? (tabs ?? []) : [...chosen, ...(tabs ?? [])];
  return (
    <div className="space-y-2">
      <Select
        value={value}
        onValueChange={(id) => {
          if (id === RELOAD) return sheet.reload();
          const tab = shown.find((tab) => tab.id === id);
          if (tab) sheet.chooseTab(tab);
        }}
        disabled={!seen && value === ""}
      >
        <SelectTrigger
          {...control}
          aria-busy={isReading}
          className="w-full [&>span]:flex-1"
        >
          {isReading && !isChoosing ? (
            <Loader2Icon className="size-4 animate-spin" />
          ) : (
            <Table2Icon className="size-4" />
          )}
          <SelectValue placeholder="Select a tab" />
        </SelectTrigger>
        <SelectContent>
          {shown.map(({ id, name }) => (
            <SelectItem key={id} value={id}>
              {name}
            </SelectItem>
          ))}
          <SelectSeparator />
          <SelectItem value={RELOAD} className="text-primary">
            {tabs ? "Reload columns" : "Show all tabs…"}
          </SelectItem>
        </SelectContent>
      </Select>
      {value !== "" && (seen?.columns ?? null) === null ? (
        <p className="text-muted-foreground text-sm">
          {isReading
            ? "Loading columns…"
            : "The columns of this tab were not read."}
        </p>
      ) : null}
    </div>
  );
}

/** Not the name of any column, because names have no spaces around them. */
const MISSING = " missing ";
const NONE = " none ";

/** One column of the chosen tab. */
export const SheetColumnField = ({ setting, ...props }: FieldProps<string>) => (
  <ColumnSelect
    {...props}
    placeholder={setting.schema.title}
    none={
      setting.field.kind === "sheet-column" ? setting.field.none : undefined
    }
  />
);

export function ColumnSelect({
  value,
  onChange,
  control,
  placeholder,
  none,
}: {
  value: string;
  onChange: (name: string) => void;
  control: Partial<FieldProps["control"]> & { "aria-label"?: string };
  placeholder?: string;
  /** What people read for no column, if they may choose that. */
  none?: string;
}) {
  const { columns: read, isReading, headingRow } = useSheet();
  const id = useId();
  const columns = read ?? [];
  const column = columns[findColumn(columns, value)];
  const isMissing =
    columns.length > 0 && value.trim() !== "" && column === undefined;
  const problem = isMissing ? notFound(value, headingRow) : null;
  const isLoading = isReading && read === null;
  if (columns.length === 0 && !isLoading) {
    return (
      <Input
        {...control}
        placeholder={none ?? placeholder}
        autoComplete="off"
        value={value}
        onChange={(event) => onChange(event.target.value)}
      />
    );
  }
  return (
    <div data-problem={problem ?? undefined}>
      <PopUp problem={problem} />
      <Select
        disabled={isLoading}
        value={isMissing ? MISSING : (column ?? (none ? NONE : ""))}
        // Radix also reports an empty value when the list changes.
        onValueChange={(name) =>
          name !== "" && onChange(name === NONE ? "" : name)
        }
      >
        <SelectTrigger
          {...control}
          aria-invalid={isMissing || control["aria-invalid"]}
          aria-describedby={
            [control["aria-describedby"], isMissing && id]
              .filter(Boolean)
              .join(" ") || undefined
          }
          aria-busy={isLoading}
          className="w-full"
        >
          <SelectValue
            placeholder={isLoading ? value || "Loading…" : placeholder}
          />
        </SelectTrigger>
        <SelectContent>
          {isMissing ? (
            <SelectItem value={MISSING} disabled>
              {value} (not found)
            </SelectItem>
          ) : null}
          {none ? <SelectItem value={NONE}>{none}</SelectItem> : null}
          {columns.map((name) => (
            <SelectItem key={name} value={name}>
              {name}
            </SelectItem>
          ))}
        </SelectContent>
      </Select>
      <Messages id={id} messages={problem ? [problem] : []} />
    </div>
  );
}
