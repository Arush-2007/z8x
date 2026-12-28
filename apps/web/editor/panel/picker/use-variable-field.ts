"use client";

import { useRef, useState } from "react";
import { caretIn, writeAndFocus } from "../insert";
import {
  applyPicked,
  type TriggerRange,
  triggerRangeBefore,
} from "./variable-field";

type Control = HTMLInputElement | HTMLTextAreaElement;

/**
 * Joins a text field to the variable picker: opens it, narrows it by what is
 * typed after `@<`, and writes what is picked at the caret.
 */
export function useVariableField<T extends Control>({
  value,
  onChange,
  opensOnFocus = true,
}: {
  value: string;
  onChange: (value: string) => void;
  /**
   * Off for a field whose picker has a button of its own. Typing `@<` opens it
   * there as well, and typing on past it closes it again.
   */
  opensOnFocus?: boolean;
}) {
  const controlRef = useRef<T>(null);
  /** The field with everything that belongs to it. Clicks in it close nothing. */
  const fieldRef = useRef<HTMLDivElement>(null);
  const [isOpen, setIsOpen] = useState(false);
  const [trigger, setTrigger] = useState<TriggerRange | null>(null);
  /** The browser keeps the caret of a field that somebody was in before. */
  const wasUsed = useRef(false);

  /** After every edit, and also when only the caret moves. */
  const follow = (control: Control) => {
    const range = triggerRangeBefore(control.value, control.selectionStart);
    setTrigger(range);
    if (range) setIsOpen(true);
    else if (!opensOnFocus) setIsOpen(false);
  };

  const caret = () => caretIn(controlRef.current, value, wasUsed.current);
  const focus = () => {
    const { start, end } = caret();
    controlRef.current?.focus();
    controlRef.current?.setSelectionRange(start, end);
  };

  return {
    controlRef,
    fieldRef,
    /** Goes to where the person was in the field, or else to its end. */
    focus,
    caret,
    /** For the control itself. */
    control: {
      ref: controlRef,
      value,
      onChange: (event: React.ChangeEvent<T>) => {
        onChange(event.currentTarget.value);
        follow(event.currentTarget);
      },
      onSelect: (event: React.SyntheticEvent<T>) => {
        if (opensOnFocus || trigger) follow(event.currentTarget);
      },
      onFocus: () => {
        wasUsed.current = true;
        if (opensOnFocus) setIsOpen(true);
      },
    },
    /** For the picker. */
    picker: {
      isOpen,
      onOpenChange: (open: boolean) => {
        if (!open) setTrigger(null);
        setIsOpen(open);
      },
      query: trigger?.query ?? null,
      fieldRef,
    },
    /**
     * Writes a text at the caret, or over the `@<…` that asked for it.
     *
     * @param save gets the whole text, for a field that saves more than that
     */
    insert: (text: string, save = onChange) => {
      const control = controlRef.current;
      const result = applyPicked(value, text, caret(), trigger);
      const write = () => {
        setTrigger(null);
        save(result.value);
      };
      writeAndFocus(control, write, result.caret);
    },
  };
}
