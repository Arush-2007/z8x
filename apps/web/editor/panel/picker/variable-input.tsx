"use client";

import type { ComponentProps } from "react";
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
export function VariableInput(props: Props<"input">) {
  const { onChange, className, ...others } = props;
  const value = onOneLine(props.value);
  const field = useVariableField<HTMLInputElement>({
    value,
    onChange: (text) => onChange(withLineBreaks(text)),
  });
  const isHighlighted = hasReference(value);
  return (
    <div ref={field.fieldRef} className="grid w-full grid-cols-1">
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
