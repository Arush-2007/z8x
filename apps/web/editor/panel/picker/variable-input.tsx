"use client";

import { type ComponentProps, useLayoutEffect, useRef, useState } from "react";
import { Textarea } from "../../../components/ui/textarea";
import { cn } from "../../../lib/utils";
import { usePanel } from "../panel-context";
import {
  adjacent,
  draw,
  raw,
  type SelectionRange,
  select,
  selected,
} from "./chip-text";
import { written } from "./picker-sources";
import { useVariableField } from "./use-variable-field";
import {
  applyPicked,
  onOneLine,
  type TriggerRange,
  triggerRangeBefore,
  withLineBreaks,
} from "./variable-field";
import { VariablePicker } from "./variable-picker";

type Props = Pick<
  ComponentProps<"input">,
  | "id"
  | "className"
  | "aria-label"
  | "aria-invalid"
  | "aria-describedby"
  | "placeholder"
  | "inputMode"
> & {
  value: string;
  onChange: (value: string) => void;
};

export function VariableInput(props: Props) {
  return (
    <Editor
      {...props}
      value={onOneLine(props.value)}
      onChange={(text) => props.onChange(withLineBreaks(text))}
    />
  );
}

export function VariableTextarea(props: Props) {
  return <Editor {...props} multiline />;
}

/** JSON stays editable as source, even when it includes references. */
export function JsonText({ value, onChange, ...props }: Props) {
  const field = useVariableField<HTMLTextAreaElement>({
    value,
    onChange,
    opensOnFocus: false,
  });
  return (
    <div className="variable-box" ref={field.fieldRef}>
      <Textarea {...props} {...field.control} />
      <VariablePicker
        {...field.picker}
        fieldButton
        onPick={(path) => field.insert(written(path))}
      />
    </div>
  );
}

type Snapshot = SelectionRange & { value: string };
const caret = (position: number) => ({ start: position, end: position });

/** The editable surface owns its DOM. React owns only the serialized text.
 * Native edits, picker inserts, clipboard operations and chip removal share
 * one history, since replacing DOM nodes invalidates browser undo ranges. */
function Editor({
  value,
  onChange,
  className,
  placeholder,
  multiline = false,
  ...props
}: Props & { multiline?: boolean }) {
  const { sources } = usePanel();
  const fieldRef = useRef<HTMLDivElement>(null);
  const ref = useRef<HTMLDivElement>(null);
  const composing = useRef(false);
  const history = useRef<{ undo: Snapshot[]; redo: Snapshot[] }>({
    undo: [],
    redo: [],
  });
  const last = useRef<SelectionRange>(caret(value.length));
  const [open, setOpen] = useState(false);
  const [trigger, setTrigger] = useState<TriggerRange | null>(null);
  const snapshot = () => ({ value, ...last.current });
  const remember = () => {
    if (ref.current && document.activeElement === ref.current)
      last.current = selected(ref.current);
  };
  const follow = (text: string, offset: number) => {
    const next = triggerRangeBefore(text, offset);
    setTrigger(next);
    setOpen(!!next);
  };
  const render = (editor: HTMLElement, text: string) => {
    draw(editor, text, sources, (range) => remove.current(range));
  };
  const write = (next: Snapshot, save = true) => {
    const editor = ref.current;
    if (!editor) return;
    if (next.value !== value && save) {
      const { undo } = history.current;
      undo.push(snapshot());
      if (undo.length > 100) undo.shift();
      history.current.redo = [];
    }
    last.current = next;
    render(editor, next.value);
    editor.focus({ preventScroll: true });
    select(editor, next);
    onChange(next.value);
    follow(next.value, next.end);
  };
  const replace = (text: string, range = last.current) => {
    const result = applyPicked(value, text, range, null);
    write({ value: result.value, ...caret(result.caret) });
  };
  const remove = useRef<(range: SelectionRange) => void>(() => {});
  useLayoutEffect(() => {
    remove.current = (range) => replace("", range);
  });
  // Source labels can arrive after the editor opens. Never disturb an IME session.
  // biome-ignore lint/correctness/useExhaustiveDependencies: redraw only for external changes
  useLayoutEffect(() => {
    const editor = ref.current;
    if (!editor || composing.current) return;
    const active = document.activeElement === editor;
    if (active) remember();
    render(editor, value);
    if (active) select(editor, last.current);
  }, [value, sources]);

  const input = (editor: HTMLElement) => {
    if (composing.current) return;
    const text = raw(editor).replaceAll("\u00a0", " ");
    const range = selected(editor);
    write({ value: text, ...range });
  };
  const travel = (back: boolean) => {
    const { undo, redo } = history.current;
    const next = (back ? undo : redo).pop();
    if (next) {
      (back ? redo : undo).push(snapshot());
      write(next, false);
    }
  };
  const copy = (event: React.ClipboardEvent, cut = false) => {
    remember();
    const { start, end } = last.current;
    if (start === end) return;
    event.preventDefault();
    const part = value.slice(start, end);
    event.clipboardData.setData(
      "text/plain",
      multiline ? part : withLineBreaks(part),
    );
    if (cut) replace("");
  };

  return (
    <div ref={fieldRef} className="variable-box">
      {/* biome-ignore lint/a11y/useSemanticElements: native inputs cannot contain atomic references */}
      <div
        {...props}
        ref={ref}
        tabIndex={0}
        contentEditable
        role="textbox"
        aria-multiline={multiline}
        aria-labelledby={props.id ? props.id + "-label" : undefined}
        aria-placeholder={placeholder}
        data-placeholder={placeholder}
        className={cn("chip-editor", className)}
        onMouseUp={remember}
        onFocus={remember}
        onKeyUp={remember}
        onCompositionStart={() => {
          remember();
          composing.current = true;
        }}
        onCompositionEnd={(event) => {
          composing.current = false;
          input(event.currentTarget);
        }}
        onBeforeInput={(event) => {
          if (!composing.current) {
            remember();
            if (event.data === "\n") {
              event.preventDefault();
              if (multiline) replace("\n");
            }
          }
        }}
        onInput={(event) => input(event.currentTarget)}
        onDrop={(event) => event.preventDefault()}
        onCopy={(event) => copy(event)}
        onCut={(event) => copy(event, true)}
        onPaste={(event) => {
          event.preventDefault();
          remember();
          const text = event.clipboardData
            .getData("text/plain")
            .replace(/\r\n?/g, "\n");
          replace(multiline ? text : onOneLine(text));
        }}
        onKeyDown={(event) => {
          if (
            composing.current ||
            event.nativeEvent.isComposing ||
            event.defaultPrevented
          )
            return;
          remember();
          const { key, ctrlKey, metaKey, shiftKey } = event;
          if (ctrlKey || metaKey) {
            const k = key.toLowerCase();
            if (k === "z" || k === "y") {
              event.preventDefault();
              event.stopPropagation();
              travel(k === "z" && !shiftKey);
            } else if (["b", "i", "u"].includes(k)) event.preventDefault();
            return;
          }
          if (key === "Enter") {
            event.preventDefault();
            if (multiline) replace("\n");
            else event.currentTarget.closest("form")?.requestSubmit();
            return;
          }
          const { start, end } = last.current;
          const deleting = key === "Backspace" || key === "Delete";
          if (!deleting && key !== "ArrowLeft" && key !== "ArrowRight") return;
          const back = key === "Backspace" || key === "ArrowLeft";
          if (start !== end && deleting) {
            event.preventDefault();
            replace("");
            return;
          }
          const range = adjacent(value, back ? start : end, back);
          if (!range || start !== end) return;
          event.preventDefault();
          if (deleting) replace("", range);
          else
            select(
              event.currentTarget,
              shiftKey ? range : caret(back ? range.start : range.end),
            );
        }}
      />
      <VariablePicker
        fieldRef={fieldRef}
        fieldButton
        isOpen={open}
        query={trigger?.query ?? null}
        onOpenChange={(isOpen) => {
          setOpen(isOpen);
          if (!isOpen) setTrigger(null);
        }}
        onPick={(path) => {
          const text = written(path);
          replace(multiline ? text : onOneLine(text), trigger ?? last.current);
        }}
      />
    </div>
  );
}
