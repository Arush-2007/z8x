"use client";

import {
  type ComponentProps,
  useEffect,
  useId,
  useLayoutEffect,
  useRef,
  useState,
} from "react";
import { Textarea } from "../../../components/ui/textarea";
import { cn } from "../../../lib/utils";
import { Messages, problemIn } from "../message";
import { usePanel } from "../panel-context";
import { PopUp } from "../pop-up";
import {
  chipBeside,
  cutsChip,
  draw,
  raw,
  type SelectionRange,
  select,
  selected,
} from "./chip-text";
import { goneIn, written } from "./picker-sources";
import { useVariableField } from "./use-variable-field";
import {
  applyPicked,
  onOneLine,
  pastedOnOneLine,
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

/** A line of text that can hold references to earlier steps. */
export function VariableInput(props: Props) {
  return (
    <Editor
      {...props}
      value={onOneLine(props.value)}
      onChange={(text) => props.onChange(withLineBreaks(text))}
    />
  );
}

/** The same with several lines. */
export function VariableTextarea(props: Props) {
  return <Editor {...props} multiline />;
}

/** JSON, which shows its references as they are written. */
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
const MOST_UNDO = 200;
/** Letters that follow each other faster than this are undone together. */
const SAME_WORD_MS = 1000;

/**
 * A text field that shows its references as chips. No form control can do that, so
 * this is an element that the browser lets people edit. React knows only the text:
 * what is inside is drawn by `chip-text.ts` after each change. A browser cannot
 * undo in what was drawn again, so the field remembers its own changes.
 */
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
  /** The last letter that was typed: when, and where the caret was after it. */
  const lastLetter = useRef({ at: 0, caret: -1 });
  const last = useRef<SelectionRange>(caret(value.length));
  const [open, setOpen] = useState(false);
  const [trigger, setTrigger] = useState<TriggerRange | null>(null);
  const snapshot = () => ({ value, ...last.current });
  const remember = () => {
    const editor = ref.current;
    if (!editor || document.activeElement !== editor) return;
    last.current = selected(editor);
    // What is marked is what a key, a copy or a paste takes.
    if (cutsChip()) select(editor, last.current);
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
      const isLetter =
        next.value.length === value.length + 1 &&
        next.start === next.end &&
        /\S/.test(next.value.charAt(next.end - 1));
      const isSameWord =
        isLetter &&
        lastLetter.current.caret === next.end - 1 &&
        Date.now() - lastLetter.current.at < SAME_WORD_MS;
      if (!isSameWord) undo.push(snapshot());
      if (undo.length > MOST_UNDO) undo.shift();
      history.current.redo = [];
      lastLetter.current = isLetter
        ? { at: Date.now(), caret: next.end }
        : { at: 0, caret: -1 };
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
  // The names of fields arrive later than the text. While letters are put together,
  // as for Hindi, drawing again would end that.
  // biome-ignore lint/correctness/useExhaustiveDependencies: nothing else changes what is drawn
  useLayoutEffect(() => {
    const editor = ref.current;
    if (!editor || composing.current) return;
    const active = document.activeElement === editor;
    if (active) remember();
    render(editor, value);
    if (active) select(editor, last.current);
  }, [value, sources]);

  // A label gives the focus only to a form control.
  const { id } = props;
  useEffect(() => {
    const label = id && document.getElementById(`${id}-label`);
    if (!label) return;
    const focus = () => ref.current?.focus();
    label.addEventListener("click", focus);
    return () => label.removeEventListener("click", focus);
  }, [id]);

  const input = (editor: HTMLElement) => {
    if (composing.current) return;
    write({ value: raw(editor), ...selected(editor) });
  };
  const travel = (back: boolean) => {
    const { undo, redo } = history.current;
    const next = (back ? undo : redo).pop();
    if (next) {
      (back ? redo : undo).push(snapshot());
      lastLetter.current = { at: 0, caret: -1 };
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

  const gone = goneIn(value, sources);
  const problem = problemIn(gone);
  const goneId = useId();
  return (
    <div ref={fieldRef} className="variable-box" data-problem={problem}>
      <PopUp problem={problem} />
      <Messages id={goneId} messages={gone} />
      {/* biome-ignore lint/a11y/useSemanticElements: native inputs cannot contain atomic references */}
      <div
        {...props}
        aria-invalid={problem !== undefined || props["aria-invalid"]}
        aria-describedby={
          [props["aria-describedby"], problem && goneId]
            .filter(Boolean)
            .join(" ") || undefined
        }
        ref={ref}
        tabIndex={0}
        contentEditable
        role="textbox"
        aria-multiline={multiline}
        aria-labelledby={props.id ? `${props.id}-label` : undefined}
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
          // React's type leaves out the text that it is about to write.
          const { data } = event as unknown as { data: string | null };
          if (composing.current || !data?.includes("\n")) return;
          // A browser would put each line into an element of its own.
          event.preventDefault();
          remember();
          replace(multiline ? data : pastedOnOneLine(data));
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
          replace(multiline ? text : pastedOnOneLine(text));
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
          if ((key === "Home" || key === "End") && !shiftKey) {
            // Chrome stops at a chip that begins or ends the text.
            const back = key === "Home";
            const chip = chipBeside(value, back ? start : end, back);
            if (chip)
              select(event.currentTarget, caret(back ? chip.start : chip.end));
            return;
          }
          const deleting = key === "Backspace" || key === "Delete";
          if (!deleting && key !== "ArrowLeft" && key !== "ArrowRight") return;
          const back = key === "Backspace" || key === "ArrowLeft";
          if (start !== end && deleting) {
            event.preventDefault();
            replace("");
            return;
          }
          const range = chipBeside(value, back ? start : end, back);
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
          // A field in Options is hidden until now, and there it has no caret.
          const behind = last.current;
          requestAnimationFrame(() => {
            const editor = ref.current;
            if (!editor || document.activeElement === editor) return;
            editor.focus({ preventScroll: true });
            select(editor, behind);
          });
        }}
      />
    </div>
  );
}
