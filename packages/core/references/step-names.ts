import { INPUTS } from "./reference";

/** Longer names do not fit below a step on the canvas. */
const LONGEST_NAME = 48;

/** What a reference can hold: `@<HTTP_REQUEST_1.body>@`. */
export const isStepName = (name: string): boolean =>
  /^[A-Za-z0-9_]+$/.test(name) && name !== INPUTS;

/**
 * The name of a new step: its node's type and a number, such as
 * `HTTP_REQUEST_1`. The number is one more than the highest in use, so a gap that
 * a deleted step leaves is not filled again.
 *
 * @param usedNames the names of all steps. Add the ones of steps that were
 * deleted and can still be brought back.
 */
export function nextStepName(
  nodeType: string,
  usedNames: Iterable<string>,
): string {
  const prefix = `${nodeType.toUpperCase().replace(/[^A-Z0-9]+/g, "_")}_`;
  let highest = 0;
  for (const name of usedNames) {
    if (!name.startsWith(prefix)) continue;
    const number = name.slice(prefix.length);
    if (/^\d{1,9}$/.test(number)) highest = Math.max(highest, Number(number));
  }
  return `${prefix}${highest + 1}`;
}

/**
 * Makes a name that a reference can hold out of what a person typed:
 * `Unpaid bills!` becomes `Unpaid_bills`. Empty when nothing can be used.
 */
export function cleanStepName(typed: string): string {
  const name = typed
    .replace(/[^A-Za-z0-9]+/g, "_")
    .replace(/^_/, "")
    .slice(0, LONGEST_NAME)
    .replace(/_$/, "");
  return isStepName(name) ? name : "";
}
