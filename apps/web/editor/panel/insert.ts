import { flushSync } from "react-dom";

type Control = HTMLInputElement | HTMLTextAreaElement;

/**
 * Where an insert lands: the selection, or where the caret was while the person is
 * somewhere else, such as in the picker. Nothing is written over then.
 *
 * @param wasUsed whether somebody was in the field before. Without that, it reports
 *   a caret at 0, which would put everything before the text.
 */
export function caretIn(
  control: Control | null,
  text: string,
  wasUsed: boolean,
): { start: number; end: number } {
  const { selectionStart: start, selectionEnd: end } = control ?? {};
  if (!wasUsed || typeof start !== "number" || typeof end !== "number") {
    return { start: text.length, end: text.length };
  }
  return document.activeElement === control
    ? { start, end }
    : { start: end, end };
}

/**
 * Writes a new text into a field, and puts the cursor in it. Draws the text at
 * once, because the cursor would otherwise move only after the next key press.
 */
export function writeAndFocus(
  control: Control | null,
  write: () => void,
  caret: number,
) {
  flushSync(write);
  control?.focus();
  control?.setSelectionRange(caret, caret);
}
