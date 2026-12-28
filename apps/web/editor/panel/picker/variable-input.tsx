"use client";

import { Plus, X } from "lucide-react";
import type { ComponentProps, ReactNode } from "react";
import { Button } from "../../../components/ui/button";
import { Input } from "../../../components/ui/input";
import { Textarea } from "../../../components/ui/textarea";
import { cn } from "../../../lib/utils";
import { usePanel } from "../panel-context";
import { written } from "./picker-sources";
import { useVariableField } from "./use-variable-field";
import { hasReference, onOneLine, withLineBreaks } from "./variable-field";
import {
  HIGHLIGHTABLE,
  HIGHLIGHTED,
  VariableHighlight,
} from "./variable-highlight";
import { VariablePicker } from "./variable-picker";

/**
 * How large the button beside a field is that opens the picker. Only a sign, for
 * a field that has others beside it.
 */
type ButtonSize = "wide" | "narrow" | "small";

type Props<Control extends "input" | "textarea"> = Omit<
  ComponentProps<Control>,
  "value" | "onChange" | "onSelect" | "onFocus" | "ref"
> & {
  value: string;
  onChange: (value: string) => void;
  /** Without it, only the field itself opens the picker. */
  button?: ButtonSize;
};

/** A line of text that can hold references to earlier steps. */
export function VariableInput(
  props: Props<"input"> & {
    /** Off for a field that has a window of its own. `@<` still opens it. */
    opensOnFocus?: boolean;
    /** More buttons, after the one that opens the picker. */
    children?: ReactNode;
  },
) {
  const { onChange, button, opensOnFocus, children, ...others } = props;
  const value = onOneLine(props.value);
  const change = (text: string) => onChange(withLineBreaks(text));
  const field = useVariableField<HTMLInputElement>({
    value,
    onChange: change,
    opensOnFocus,
  });
  const isHighlighted = hasReference(value);
  // Room for the clear button. The highlight needs the same.
  const className = cn(props.className, button && value !== "" && "pr-9");
  return (
    <WithButtons
      field={field}
      button={button}
      onClear={value === "" ? null : () => change("")}
      isInline
      more={children}
    >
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
    </WithButtons>
  );
}

/** The same with several lines. */
export function VariableTextarea(props: Props<"textarea">) {
  const { value, onChange, button, ...others } = props;
  const field = useVariableField<HTMLTextAreaElement>({ value, onChange });
  const isHighlighted = hasReference(value);
  const className = cn(props.className, button && value !== "" && "pr-9");
  return (
    <WithButtons
      field={field}
      button={button}
      onClear={value === "" ? null : () => onChange("")}
    >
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
    </WithButtons>
  );
}

/** A field with a button that empties it, and one that opens the picker. */
function WithButtons({
  field,
  button,
  onClear,
  isInline = false,
  more,
  children,
}: {
  field: Pick<
    ReturnType<typeof useVariableField>,
    "fieldRef" | "focus" | "picker"
  >;
  button: ButtonSize | undefined;
  /** Null while there is nothing to clear. */
  onClear: (() => void) | null;
  /** The field has one line. */
  isInline?: boolean;
  more?: ReactNode;
  children: ReactNode;
}) {
  const { takesReferences } = usePanel();
  if (!button) {
    return (
      <div ref={field.fieldRef} className="grid w-full grid-cols-1">
        {children}
      </div>
    );
  }
  return (
    <div
      ref={field.fieldRef}
      className={cn(
        "flex w-full items-start",
        button === "wide" ? "gap-2" : "gap-1.5",
      )}
    >
      <div className="relative grid min-w-0 flex-1 grid-cols-1">
        {children}
        {onClear ? (
          <ClearButton
            isInline={isInline}
            onClear={() => {
              onClear();
              field.focus();
            }}
          />
        ) : null}
      </div>
      {takesReferences ? (
        <Button
          type="button"
          variant="outline"
          size={
            button === "wide"
              ? "default"
              : button === "narrow"
                ? "icon-lg"
                : "icon-sm"
          }
          className={cn(button === "wide" && "h-10")}
          aria-label="Insert a field"
          // The field keeps the focus, and with it the place of the caret.
          onMouseDown={(event) => event.preventDefault()}
          onClick={() => {
            field.focus();
            field.picker.onOpenChange(true);
          }}
        >
          <Plus className="size-4" />
          {button === "wide" ? "Field" : null}
        </Button>
      ) : null}
      {more}
    </div>
  );
}

/** In the corner of a field, which needs room for it on its right side. */
export const ClearButton = ({
  isInline,
  onClear,
}: {
  isInline: boolean;
  onClear: () => void;
}) => (
  <button
    type="button"
    aria-label="Clear"
    className={cn(
      "absolute top-0 right-0 flex w-9 items-center justify-center rounded-r-xl text-muted-foreground outline-none hover:text-foreground focus-visible:ring-[3px] focus-visible:ring-ring/50",
      isInline ? "h-full" : "h-10",
    )}
    onClick={onClear}
  >
    <X className="size-4" />
  </button>
);
