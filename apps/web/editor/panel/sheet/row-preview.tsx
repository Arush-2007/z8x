"use client";

import { findColumn, letterOf } from "@z8x/core/columns";
import type { NodeDescription } from "@z8x/core/node-format";
import { Hash, Table2, X } from "lucide-react";
import { useState } from "react";
import { Button } from "../../../components/ui/button";
import {
  Dialog,
  DialogClose,
  DialogContent,
  DialogDescription,
  DialogTitle,
  DialogTrigger,
} from "../../../components/ui/dialog";
import { StepIcon } from "../../step-icon";
import { type Form, type Row, settingsOf, shownSettings } from "../form";
import { ShownText } from "../picker/shown-text";
import { columnsBeside, withCreated } from "./columns-beside";
import { matchColumns } from "./match-columns";
import { seenIn, tableSettingsOf } from "./table-settings";

/** “Preview”: the row that the step will write, with the names of its fields. */
export function RowPreview({
  node,
  form,
  disabled,
}: {
  node: NodeDescription;
  form: Form;
  disabled: boolean;
}) {
  const [isOpen, setIsOpen] = useState(false);
  const table = tableSettingsOf(node.input);
  const seen = table && seenIn(form.hidden[table.seen]);
  const setting = shownSettings(node.input, form).find(
    ({ field }) => field.kind === "sheet-columns",
  );
  const read = seen?.columns ?? null;
  if (!seen || read?.length === 0 || setting?.field.kind !== "sheet-columns") {
    return null;
  }
  const { someOnly, numbered, created } = columnsBeside(setting.field, {
    settings: settingsOf(node.input),
    form,
  });
  // A few columns of an old row are no new row.
  if (someOnly) return null;
  const { columns } = matchColumns(
    withCreated(read ?? [], created),
    form.values[setting.name] as Row[],
  );
  return (
    <Dialog open={isOpen} onOpenChange={setIsOpen}>
      <DialogTrigger asChild>
        <Button
          type="button"
          variant="outline"
          className="text-primary"
          disabled={disabled || read === null}
        >
          <Table2 /> Preview
        </Button>
      </DialogTrigger>
      <DialogContent className="row-preview" showCloseButton={false}>
        <div className="flex items-center gap-3">
          <span className="grid size-9 shrink-0 place-items-center rounded-[10px] bg-primary/10 text-primary">
            <StepIcon node={node} className="size-6" />
          </span>
          <div className="min-w-0 flex-1">
            <DialogTitle>Row preview</DialogTitle>
            <DialogDescription className="wrap-anywhere">
              {seen.spreadsheet} / {seen.tab}
            </DialogDescription>
          </div>
          <span className="text-[13px] text-muted-foreground">
            {columns.length === 1 ? "1 column" : `${columns.length} columns`}
          </span>
          <DialogClose asChild>
            <Button
              type="button"
              variant="ghost"
              size="icon"
              className="text-muted-foreground"
              aria-label="Close preview"
            >
              <X />
            </Button>
          </DialogClose>
        </div>
        {/* biome-ignore lint/a11y/noNoninteractiveTabindex: the keyboard scrolls it */}
        <div className="themed-scrollbar overflow-x-auto" tabIndex={0}>
          <table>
            <thead>
              <tr>
                {columns.map(({ name }, index) => (
                  <th key={name} scope="col">
                    <span aria-hidden className="column-place">
                      {letterOf(index)}
                    </span>
                    {name}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              <tr>
                {columns.map(({ name, row }) => (
                  <td key={name}>
                    {findColumn(numbered, name) !== -1 ? (
                      <span className="inline-flex items-center gap-1 text-emerald-700 dark:text-emerald-300">
                        <Hash className="size-3.5" /> Auto-number
                      </span>
                    ) : row?.value.trim() ? (
                      <ShownText>{row.value}</ShownText>
                    ) : (
                      <span className="text-muted-foreground">Empty</span>
                    )}
                  </td>
                ))}
              </tr>
            </tbody>
          </table>
        </div>
      </DialogContent>
    </Dialog>
  );
}
