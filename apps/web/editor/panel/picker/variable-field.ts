import { replaceReferences } from "@z8x/core/references";

/** What a person types to ask for the picker: the beginning of a reference. */
export const PICKER_TRIGGER = "@<";

export interface TriggerRange {
  start: number;
  end: number;
  /** What was typed since the `@<`. The picker narrows itself by it. */
  query: string;
}

/**
 * Ends the search for an unfinished reference. `>` and `@` are its own last
 * signs. A space means that the person went on writing: without that rule, an
 * abandoned `@<` would claim the rest of the sentence.
 */
const NOT_IN_PATH = /[>@\s]/;

/**
 * The unfinished `@<…` right before the caret, with everything typed since, or
 * null. The range covers both, because a pick must replace both.
 */
export function triggerRangeBefore(
  value: string,
  caret: number | null,
): TriggerRange | null {
  if (caret === null || caret < PICKER_TRIGGER.length) return null;
  const start = value.lastIndexOf(
    PICKER_TRIGGER,
    caret - PICKER_TRIGGER.length,
  );
  if (start < 0) return null;
  const query = value.slice(start + PICKER_TRIGGER.length, caret);
  return NOT_IN_PATH.test(query) ? null : { start, end: caret, query };
}

/** The trigger was found some keystrokes ago, so the text may have changed. */
function isStillOpen(value: string, { start, end }: TriggerRange): boolean {
  return (
    end <= value.length &&
    value.startsWith(PICKER_TRIGGER, start) &&
    !NOT_IN_PATH.test(value.slice(start + PICKER_TRIGGER.length, end))
  );
}

/**
 * Writes what was picked into a text: over the whole `@<…` that is being typed,
 * or else over the selection.
 */
export function applyPicked(
  value: string,
  picked: string,
  selection: { start: number; end: number },
  trigger: TriggerRange | null,
): { value: string; caret: number } {
  const range = trigger && isStillOpen(value, trigger) ? trigger : selection;
  return {
    value: value.slice(0, range.start) + picked + value.slice(range.end),
    caret: range.start + picked.length,
  };
}

const LINE_BREAK = "↵";

/**
 * An input drops line breaks at the next key, but the question of a form may have
 * one, and then its reference would find nothing. So an input shows a sign.
 */
export const onOneLine = (text: string): string =>
  text.replaceAll("\n", LINE_BREAK);

/**
 * The same for a text from elsewhere, such as a cell of Excel, which ends with a
 * line break. Only the line breaks inside its references mean something.
 */
export const pastedOnOneLine = (text: string): string =>
  splitReferences(text.replace(/^\n+|\n+$/g, ""))
    .map(({ text, isReference }) =>
      isReference ? onOneLine(text) : text.replace(/\s*\n\s*/g, " "),
    )
    .join("");

/** The opposite of `onOneLine`. */
export const withLineBreaks = (text: string): string =>
  text.replaceAll(LINE_BREAK, "\n");

export interface FieldSegment {
  text: string;
  isReference: boolean;
}

/** Splits a text into its references and what is between them, in order. */
export function splitReferences(value: string): FieldSegment[] {
  const segments: FieldSegment[] = [];
  let last = 0;
  const add = (end: number, isReference: boolean) => {
    if (end > last) {
      segments.push({ text: value.slice(last, end), isReference });
    }
    last = end;
  };
  replaceReferences(value, (_reference, written) => {
    const start = value.indexOf(written, last);
    add(start, false);
    add(start + written.length, true);
    return written;
  });
  add(value.length, false);
  return segments;
}

export const hasReference = (value: string): boolean =>
  splitReferences(value).some(({ isReference }) => isReference);
