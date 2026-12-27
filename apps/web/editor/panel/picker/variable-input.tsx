"use client";

import { Plus, X } from "lucide-react";
import type { ComponentProps } from "react";
import { Button } from "../../../components/ui/button";
import { Input } from "../../../components/ui/input";
import { Textarea } from "../../../components/ui/textarea";
import { cn } from "../../../lib/utils";
import { written } from "./picker-sources";
import { useVariableField } from "./use-variable-field";
import { hasReference, onOneLine, withLineBreaks } from "./variable-field";
import {
  HIGHLIGHTABLE,
  HIGHLIGHTED,
  VariableHighlight,
} from "./variable-highlight";
import { VariablePicker } from "./variable-picker";

type Props<Control extends "input" | "textarea"> = Omit<
  ComponentProps<Control>,
  "value" | "onChange" | "onSelect" | "onFocus" | "ref"
> & { value: string; onChange: (value: string) => void };

/** A line of text that can hold references to earlier steps. */
export function VariableInput(
  props: Props<"input"> & {
    /** Also shows buttons that open the picker, and that take a field out. */
    hasButtons?: boolean;
  },
) {
  const { onChange, hasButtons = false, ...others } = props;
  const value = onOneLine(props.value);
  const field = useVariableField<HTMLInputElement>({
    value,
    onChange: (text) => onChange(withLineBreaks(text)),
  });
  const isHighlighted = hasReference(value);
  const canClear = hasButtons && isHighlighted;
  // Room for the button. The highlight needs the same.
  const className = cn(props.className, canClear && "pr-9");
  const input = (
    <>
      <Input
        autoComplete="off"
        {...others}
        {...field.control}
        className={cn(
          "col-start-1 row-start-1",
          HIGHLIGHTABLE,
          className,
          isHighlighted && HIGHLIGHTED,
        )}
      />
      {isHighlighted ? (
        <VariableHighlight
          value={value}
          controlRef={field.controlRef}
          className={className}
        />
      ) : null}
      <VariablePicker
        {...field.picker}
        onPick={(path) => field.insert(onOneLine(written(path)))}
      />
    </>
  );
  if (!hasButtons) {
    return (
      <div ref={field.fieldRef} className="grid w-full grid-cols-1">
        {input}
      </div>
    );
  }
  return (
    <div ref={field.fieldRef} className="flex w-full items-center gap-2">
      <div className="relative grid min-w-0 flex-1 grid-cols-1">
        {input}
        {canClear ? (
          <button
            type="button"
            aria-label="Clear"
            className="absolute inset-y-0 right-0 flex w-9 items-center justify-center rounded-r-xl text-muted-foreground outline-none hover:text-foreground focus-visible:ring-[3px] focus-visible:ring-ring/50"
            onClick={() => {
              onChange("");
              field.controlRef.current?.focus();
            }}
          >
            <X className="size-4" />
          </button>
        ) : null}
      </div>
      <Button
        type="button"
        variant="outline"
        aria-label="Insert a field"
        onClick={() => {
          field.controlRef.current?.focus();
          field.picker.onOpenChange(true);
        }}
      >
        <Plus className="size-4" />
        Field
      </Button>
    </div>
  );
}

/** The same with several lines. */
export function VariableTextarea(props: Props<"textarea">) {
  const { value, onChange, className, ...others } = props;
  const field = useVariableField<HTMLTextAreaElement>({ value, onChange });
  const isHighlighted = hasReference(value);
  return (
    <div ref={field.fieldRef} className="grid w-full grid-cols-1">
      <Textarea
        {...others}
        {...field.control}
        className={cn(
          "col-start-1 row-start-1",
          HIGHLIGHTABLE,
          className,
          isHighlighted && HIGHLIGHTED,
        )}
      />
      {isHighlighted ? (
        <VariableHighlight
          value={value}
          controlRef={field.controlRef}
          isMultiline
          className={className}
        />
      ) : null}
      <VariablePicker
        {...field.picker}
        onPick={(path) => field.insert(written(path))}
      />
    </div>
  );
}
