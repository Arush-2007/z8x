import { NODE_LABEL_MAX_WIDTH } from "./canvas-metrics";

/**
 * A step's name as people read it on the canvas. What is saved keeps its `_`,
 * because other steps find it by that name.
 */
export const shownName = (name: string) => name.replaceAll("_", " ").trim();

/**
 * About how wide a text is, without asking the browser, which would have to lay
 * out the page first. It is rather too wide than too narrow.
 */
export function widthOf(text: string, size: number): number {
  let letters = 0;
  for (const letter of text) letters += /[a-z ]/.test(letter) ? 0.58 : 0.74;
  return letters * size;
}

export const widthOfName = (name: string) => widthOf(shownName(name), 13);

/** Half of the width that a step's name takes below it. */
export const halfNameOf = (name: string) =>
  Math.min(widthOfName(name), NODE_LABEL_MAX_WIDTH) / 2;

/**
 * At 100%. Names that grow become longer than wide, so that they never touch. Only
 * beside a stretched list they stay as wide as this.
 */
export const WIDE_NAME = 130;
