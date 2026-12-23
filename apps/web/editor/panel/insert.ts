import { flushSync } from "react-dom";

type Control = HTMLInputElement | HTMLTextAreaElement;

/**
 * Where an insert lands: the selection, or the end of the text while the person
 * is somewhere else. A field that was never clicked reports a caret at 0, which
 * would put everything before the text.
 */
export function caretIn(
  control: Control | null,
  text: string,
): { start: number; end: number } {
  if (
    control === null ||
    document.activeElement !== control ||
    control.selectionStart === null ||
    control.selectionEnd === null
  ) {
    return { start: text.length, end: text.length };
  }
  return { start: control.selectionStart, end: control.selectionEnd };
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
