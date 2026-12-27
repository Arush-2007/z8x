"use client";

import { findColumn } from "@z8x/core/columns";
import { FileSpreadsheetIcon, Loader2Icon, RefreshCwIcon } from "lucide-react";
import { Button } from "../../../components/ui/button";
import { Input } from "../../../components/ui/input";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "../../../components/ui/select";
import { cn } from "../../../lib/utils";
import type { FieldProps } from "../fields/field-props";
import { usePanel } from "../panel-context";
import { useSheet } from "./sheet-context";

/** Opens Google's own window for choosing a spreadsheet. */
export function GoogleSheetField({
  setting,
  value,
  control,
}: FieldProps<string>) {
  const { seen, isReading, isChoosing, problem, isOtherAccount, choose } =
    useSheet();
  const email = usePanel().account?.chosen?.accountName;
  const name = value === "" ? "" : seen?.spreadsheet || value;
  return (
    <div className="space-y-2">
      <Button
        {...control}
        type="button"
        variant="outline"
        aria-label={`${setting.schema.title}: ${name || "none chosen"}`}
        disabled={isChoosing}
        onClick={choose}
        className={cn(
          "h-auto min-h-9 w-full justify-between whitespace-normal rounded-xl px-3 text-left font-normal",
          !name && "text-muted-foreground",
        )}
      >
        <span className="wrap-anywhere min-w-0">
          {name || "Select a spreadsheet"}
        </span>
        {isReading ? (
          <Loader2Icon className="size-4 animate-spin opacity-50" />
        ) : (
          <FileSpreadsheetIcon className="size-4 opacity-50" />
        )}
      </Button>
      {problem ? (
        <p role="alert" className="break-words text-destructive text-sm">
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
const OTHERS = "others";

/** The tabs of the chosen spreadsheet, and what was found in the chosen one. */
export function SheetTabField({ value, control }: FieldProps<string>) {
  const sheet = useSheet();
  const { seen, tabs, isReading, renames } = sheet;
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
          if (id === OTHERS) return sheet.reload();
          const tab = shown.find((tab) => tab.id === id);
          if (tab) sheet.chooseTab(tab);
        }}
        disabled={!seen && value === ""}
      >
        <SelectTrigger {...control} className="w-full">
          <SelectValue placeholder="Select a tab" />
        </SelectTrigger>
        <SelectContent>
          {shown.map(({ id, name }) => (
            <SelectItem key={id} value={id}>
              {name}
            </SelectItem>
          ))}
          {tabs ? null : <SelectItem value={OTHERS}>Show all tabs…</SelectItem>}
        </SelectContent>
      </Select>
      {value === "" ? null : (
        <div className="flex items-center justify-between gap-3">
          <p className="text-muted-foreground text-sm">
            {isReading ? "Loading columns…" : foundIn(seen?.columns ?? null)}
          </p>
          <Button
            type="button"
            variant="outline"
            size="sm"
            disabled={isReading}
            onClick={sheet.reload}
          >
            <RefreshCwIcon className="size-4" />
            Reload columns
          </Button>
        </div>
      )}
      {renames.size > 0 ? (
        <div
          role="status"
          className="space-y-1 break-words rounded-md border p-3 text-sm"
        >
          {[...renames].map(([was, is]) => (
            <p key={was}>
              The column “{was}” is now “{is}”.
            </p>
          ))}
          <p className="text-muted-foreground">
            Save to use the new name in every step of this workflow.
          </p>
        </div>
      ) : null}
    </div>
  );
}

function foundIn(columns: string[] | null): string {
  if (!columns) return "The columns of this tab were not read.";
  if (columns.length === 0) {
    return "No column names found in the first row of this tab.";
  }
  return columns.length === 1 ? "1 column" : `${columns.length} columns`;
}

/** Not the name of any column, because names have no spaces around them. */
const MISSING = " missing ";

/** One column of the chosen tab. */
export function SheetColumnField({
  setting,
  value,
  onChange,
  control,
}: FieldProps<string>) {
  const columns = useSheet().seen?.columns ?? [];
  if (columns.length === 0) {
    return (
      <Input
        {...control}
        placeholder={setting.schema.title}
        autoComplete="off"
        value={value}
        onChange={(event) => onChange(event.target.value)}
      />
    );
  }
  const column = columns[findColumn(columns, value)];
  const isMissing = value.trim() !== "" && column === undefined;
  return (
    <Select
      value={isMissing ? MISSING : (column ?? "")}
      // Radix also reports an empty value when the list changes.
      onValueChange={(name) => name !== "" && onChange(name)}
    >
      <SelectTrigger
        {...control}
        aria-invalid={isMissing || control["aria-invalid"]}
        className="w-full"
      >
        <SelectValue placeholder={setting.schema.title} />
      </SelectTrigger>
      <SelectContent>
        {isMissing ? (
          <SelectItem value={MISSING} disabled>
            {value} (not found)
          </SelectItem>
        ) : null}
        {columns.map((name) => (
          <SelectItem key={name} value={name}>
            {name}
          </SelectItem>
        ))}
      </SelectContent>
    </Select>
  );
}
