import { isMissing, type PickerSource, stepAndField } from "./picker-sources";
import { splitReferences, withLineBreaks } from "./variable-field";

/** In the saved text, where a chip is as long as its whole reference. */
export interface SelectionRange {
  start: number;
  end: number;
}

/** The text that is saved for a part of the field. */
export function raw(node: Node): string {
  if (node instanceof HTMLElement && node.dataset.reference) {
    return node.dataset.reference;
  }
  if (node.nodeType === Node.TEXT_NODE) return node.textContent ?? "";
  return Array.from(node.childNodes, raw).join("");
}

const chipAround = (node: Node) =>
  (node instanceof Element ? node : node.parentElement)?.closest(
    "[data-reference]",
  );

/** Whether only a part of a chip is selected, such as a word after a double-click. */
export function cutsChip(): boolean {
  const selection = window.getSelection();
  if (!selection?.rangeCount || selection.isCollapsed) return false;
  const { startContainer, endContainer } = selection.getRangeAt(0);
  return Boolean(chipAround(startContainer) ?? chipAround(endContainer));
}

/**
 * What is selected in the field, with the whole of each chip that it touches. Its
 * end, while the person is somewhere else.
 */
export function selected(editor: HTMLElement): SelectionRange {
  const selection = window.getSelection();
  if (
    !selection?.rangeCount ||
    !editor.contains(selection.getRangeAt(0).commonAncestorContainer)
  ) {
    const end = raw(editor).length;
    return { start: end, end };
  }
  const range = selection.getRangeAt(0).cloneRange();
  if (!range.collapsed) {
    const first = chipAround(range.startContainer);
    const last = chipAround(range.endContainer);
    if (first) range.setStartBefore(first);
    if (last) range.setEndAfter(last);
  }
  const before = range.cloneRange();
  before.selectNodeContents(editor);
  before.setEnd(range.startContainer, range.startOffset);
  const start = raw(before.cloneContents()).length;
  return { start, end: start + raw(range.cloneContents()).length };
}

export function select(editor: HTMLElement, { start, end }: SelectionRange) {
  const pointAt = (offset: number): [Node, number] => {
    let left = offset;
    for (const [index, child] of [...editor.childNodes].entries()) {
      // The one that `draw` puts at the end. Behind it, letters would go astray.
      if (child.nodeName === "BR") return [editor, index];
      const { length } = raw(child);
      if (child.nodeType === Node.TEXT_NODE && left <= length) {
        return [child, left];
      }
      if (left < length) return [editor, left > 0 ? index + 1 : index];
      left -= length;
    }
    return [editor, editor.childNodes.length];
  };
  window.getSelection()?.setBaseAndExtent(...pointAt(start), ...pointAt(end));
}

/**
 * The chip right before or after the caret. Keys go past it as a whole. Inside a
 * text the browser handles them, because a letter may be several signs.
 */
export function chipBeside(
  value: string,
  caret: number,
  isBefore: boolean,
): SelectionRange | null {
  let start = 0;
  for (const { text, isReference } of splitReferences(value)) {
    const end = start + text.length;
    if (isReference && caret === (isBefore ? end : start)) {
      return { start, end };
    }
    start = end;
  }
  return null;
}

/** Draws the text again, with a chip for each reference. */
export function draw(
  editor: HTMLElement,
  value: string,
  sources: PickerSource[],
  remove: (range: SelectionRange) => void,
) {
  let start = 0;
  const parts: Node[] = splitReferences(value).map(({ text, isReference }) => {
    const range = { start, end: start + text.length };
    start = range.end;
    return isReference
      ? chipFor(text, sources, () => remove(range))
      : document.createTextNode(text);
  });
  // Without something after it, a browser neither shows an empty last line nor
  // lets the caret go behind a chip.
  if (/(\n|>@)$/.test(value)) parts.push(document.createElement("br"));
  editor.replaceChildren(...parts);
}

function chipFor(
  reference: string,
  sources: PickerSource[],
  remove: () => void,
): HTMLElement {
  const path = withLineBreaks(reference.slice(2, -2)).trim();
  const { step, field } = stepAndField(path, sources);
  const chip = document.createElement("span");
  chip.contentEditable = "false";
  chip.dataset.reference = reference;
  chip.dataset.missing = String(isMissing(path, sources));
  chip.title = path;

  const stepName = document.createElement("strong");
  stepName.append(...breakable(step));
  const names = document.createElement("span");
  names.append(stepName);
  chip.append(names);
  if (field !== "") {
    const fieldName = document.createElement("span");
    fieldName.append(...breakable(field));
    const both = document.createElement("span");
    both.append("› ", fieldName);
    names.append(both);
  }

  const button = document.createElement("button");
  button.type = "button";
  button.setAttribute(
    "aria-label",
    `Remove ${[step, field].filter(Boolean).join(" › ")}`,
  );
  button.title = "Remove";
  // The keyboard removes a chip with Backspace, and Tab goes on to the next field.
  button.tabIndex = -1;
  button.textContent = "×";
  // The caret stays in the text.
  button.onmousedown = (event) => event.preventDefault();
  button.onclick = remove;
  chip.append(button);
  return chip;
}

/** Names of steps have no spaces, so a long one may go on after a “_”. */
const breakable = (name: string): (string | Node)[] =>
  name
    .split(/(?<=_)/)
    .flatMap((part, index) =>
      index === 0 ? [part] : [document.createElement("wbr"), part],
    );
