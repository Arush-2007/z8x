"use client";

import { findColumn } from "@z8x/core/columns";
import {
  ChevronRightIcon,
  FileSpreadsheetIcon,
  Loader2Icon,
  RefreshCwIcon,
} from "lucide-react";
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
import { Notice, RED_TEXT } from "../message";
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
  // While it reads, nobody knows yet whether this account can open the file.
  const isOther = isOtherAccount && value !== "" && !isReading;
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
          "h-auto min-h-9 w-full justify-start gap-2.5 whitespace-normal px-3 text-left font-normal",
          !name && "text-muted-foreground",
        )}
      >
        {name ? (
          // biome-ignore lint/performance/noImgElement: a small picture of ours
          <img src="/logos/google-sheets.svg" alt="" className="size-4" />
        ) : (
          <FileSpreadsheetIcon className="size-4" />
        )}
        <span className="wrap-anywhere min-w-0 flex-1">
          {name || "Select a spreadsheet"}
        </span>
        <span
          aria-hidden
          className="flex items-center gap-2.5 font-medium text-[13px] text-primary"
        >
          {name ? "Change" : "Choose"}
          {isChoosing ? (
            <Loader2Icon className="size-4 animate-spin" />
          ) : (
            <ChevronRightIcon className="size-4" />
          )}
        </span>
      </Button>
      {isOther ? (
        <Notice title="Another account chose this spreadsheet.">
          <p>
            {problem ??
              `Choose the file again${email ? ` with ${email}` : ""} using Change above.`}
          </p>
        </Notice>
      ) : problem ? (
        <Problem text={problem} />
      ) : null}
    </div>
  );
}

/** Its first sentence says what happened, and the rest what to do. */
function Problem({ text }: { text: string }) {
  const [, title = text, rest] = /^(.+?[.!?])\s+(.+)$/s.exec(text) ?? [];
  return <Notice title={title}>{rest ? <p>{rest}</p> : null}</Notice>;
}

/** Not a tab's id, which is a number. */
const OTHERS = "others";

/** The tabs of the chosen spreadsheet, and what was found in the chosen one. */
export function SheetTabField({ value, control }: FieldProps<string>) {
  const sheet = useSheet();
  const { seen, tabs, isReading, isUnread, renames } = sheet;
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
          <p
            className={cn(
              "flex items-center gap-2 text-sm",
              isUnread ? RED_TEXT : "text-muted-foreground",
            )}
          >
            {isReading ? (
              <>
                <RefreshCwIcon
                  aria-hidden
                  className="size-3.5 animate-spin text-primary"
                />
                Loading columns…
              </>
            ) : isUnread ? (
              "The columns could not be read."
            ) : (
              foundIn(seen?.columns ?? null)
            )}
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
        <Notice
          isGood
          title={[...renames].map(([was, is]) => (
            <p key={was}>
              The column “{was}” is now “{is}”.
            </p>
          ))}
        >
          <p>
            Save to use the new {renames.size === 1 ? "name" : "names"} in every
            step of this workflow.
          </p>
        </Notice>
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
        className={cn("w-full", isMissing && RED_TEXT)}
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
