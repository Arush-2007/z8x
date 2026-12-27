"use client";

import { PlusIcon } from "lucide-react";
import { useRef } from "react";
import { Button } from "../../../components/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "../../../components/ui/dropdown-menu";
import { Label } from "../../../components/ui/label";
import { Textarea } from "../../../components/ui/textarea";
import type { FieldProps } from "../fields/field-props";
import { useSheet } from "../sheet/sheet-context";

/** A formula in Google's language, with the names of columns in brackets. */
export function SheetFormulaField({
  setting,
  value,
  onChange,
  control,
}: FieldProps<string>) {
  // Such a name would end at its first bracket.
  const columns = (useSheet().seen?.columns ?? []).filter(
    (name) => !name.includes("]"),
  );
  const text = useRef<HTMLTextAreaElement>(null);
  /** Before the first click, a browser says that the cursor is at the start. */
  const hasCursor = useRef(false);
  /** Where the cursor goes when the menu has closed, after a pick. */
  const next = useRef<number | null>(null);

  const insert = (column: string) => {
    // A field keeps its cursor while the menu has the focus.
    const { selectionStart: start, selectionEnd: end } =
      hasCursor.current && text.current
        ? text.current
        : { selectionStart: value.length, selectionEnd: value.length };
    const name = `[${column}]`;
    next.current = start + name.length;
    onChange(value.slice(0, start) + name + value.slice(end));
  };

  return (
    <div className="space-y-2">
      <div className="flex min-h-8 items-center justify-between gap-3">
        <Label
          htmlFor={control.id}
          data-error={control["aria-invalid"]}
          className="data-[error=true]:text-destructive"
        >
          {setting.schema.title}
        </Label>
        {columns.length > 0 ? (
          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <Button type="button" variant="link" size="sm">
                <PlusIcon className="size-4" />
                Insert column
              </Button>
            </DropdownMenuTrigger>
            <DropdownMenuContent
              align="end"
              className="themed-scrollbar max-h-72 max-w-[80vw] overflow-y-auto"
              onCloseAutoFocus={(event) => {
                if (next.current === null) return;
                // Back to the text, behind the name, so that typing goes on.
                event.preventDefault();
                text.current?.focus();
                text.current?.setSelectionRange(next.current, next.current);
                next.current = null;
              }}
            >
              {columns.map((name) => (
                <DropdownMenuItem key={name} onSelect={() => insert(name)}>
                  <span className="wrap-anywhere">{name}</span>
                </DropdownMenuItem>
              ))}
            </DropdownMenuContent>
          </DropdownMenu>
        ) : null}
      </div>
      <Textarea
        {...control}
        ref={text}
        value={value}
        placeholder={setting.field.placeholder}
        autoComplete="off"
        autoCorrect="off"
        autoCapitalize="off"
        spellCheck={false}
        className="min-h-20 font-mono text-sm"
        onChange={(event) => onChange(event.target.value)}
        onFocus={() => {
          hasCursor.current = true;
        }}
      />
    </div>
  );
}
