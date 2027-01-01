import type { PickerSource } from "./picker-sources";
import { splitReferences, withLineBreaks } from "./variable-field";

export interface SelectionRange {
  start: number;
  end: number;
}

/** DOM offsets count a chip once. Our offsets always count its entire reference. */
export function raw(node: Node): string {
  if (node instanceof HTMLElement && node.dataset.reference)
    return node.dataset.reference;
  if (node.nodeType === Node.TEXT_NODE) return node.textContent ?? "";
  return Array.from(node.childNodes, raw).join("");
}

export function selected(editor: HTMLElement): SelectionRange {
  const selection = window.getSelection();
  if (
    !selection?.rangeCount ||
    !editor.contains(selection.getRangeAt(0).commonAncestorContainer)
  ) {
    const end = raw(editor).length;
    return { start: end, end };
  }
  const range = selection.getRangeAt(0);
  const before = range.cloneRange();
  before.selectNodeContents(editor);
  before.setEnd(range.startContainer, range.startOffset);
  const start = raw(before.cloneContents()).length;
  return { start, end: start + raw(range.cloneContents()).length };
}

export function select(editor: HTMLElement, { start, end }: SelectionRange) {
  function point(offset: number): [Node, number] {
    let index = 0;
    for (const child of Array.from(editor.childNodes)) {
      const length = raw(child).length;
      if (child.nodeType === Node.TEXT_NODE && offset <= length)
        return [child, offset];
      if (offset < length) return [editor, index + (offset > 0 ? 1 : 0)];
      offset -= length;
      index++;
    }
    return [editor, index];
  }
  window.getSelection()?.setBaseAndExtent(...point(start), ...point(end));
}

/** Only intercept keys at a chip boundary. The browser handles graphemes in text. */
export function adjacent(value: string, offset: number, back: boolean) {
  let start = 0;
  for (const part of splitReferences(value)) {
    const end = start + part.text.length;
    if (part.isReference && offset === (back ? end : start))
      return { start, end };
    start = end;
  }
  return null;
}

export function draw(
  editor: HTMLElement,
  value: string,
  sources: PickerSource[],
  remove: (range: SelectionRange) => void,
) {
  let start = 0;
  const children = splitReferences(value).map(({ text, isReference }) => {
    const range = { start, end: start + text.length };
    start = range.end;
    if (!isReference) return document.createTextNode(text);
    const path = withLineBreaks(text.slice(2, -2));
    const [step] = path.split(".");
    const source = sources.find((source) => source.label === step);
    const field = source?.fields.find((field) => field.path === path);
    const chip = document.createElement("span");
    chip.contentEditable = "false";
    chip.dataset.reference = text;
    chip.dataset.missing = String(!field || !!field.blocked);
    chip.title = path;
    const name = document.createElement("strong");
    name.textContent = step ?? "";
    const label = document.createElement("span");
    label.textContent = field?.label ?? path.split(".").at(-1) ?? path;
    const button = document.createElement("button");
    button.type = "button";
    button.setAttribute("aria-label", "Remove " + path);
    button.textContent = "×";
    button.onmousedown = (event) => event.preventDefault();
    button.onclick = () => remove(range);
    chip.append(name, " › ", label, button);
    return chip;
  });
  editor.replaceChildren(...children);
}
