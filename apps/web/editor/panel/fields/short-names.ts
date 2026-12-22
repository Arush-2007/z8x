/**
 * Formulas and code cannot hold references, so each field that a person picks
 * becomes a value with a short name. These functions choose and change the names.
 */
const NAME = /^\p{L}[\p{L}\p{M}\p{N}_]*$/u;
const LETTER = String.raw`[\p{L}\p{M}\p{N}_$]`;

/** What a formula calls a function. A value cannot take these names. */
const TAKEN = ["round", "floor", "ceil", "abs"];

/** Whether both a formula and code can use a value by this name. */
export const isShortName = (name: string): boolean =>
  NAME.test(name) && !TAKEN.includes(name.toLowerCase());

/**
 * A name for a field: the last part of its path that says something, such as
 * `price` for `ORDER_1.body.items.0.price`.
 */
export function shortNameFor(path: string, usedNames: string[]): string {
  const last = path
    .split(".")
    .map((part) =>
      part
        .replace(/[^\p{L}\p{M}\p{N}]+/gu, "_")
        .replace(/^[^\p{L}]+|_+$/gu, ""),
    )
    .findLast((part) => part !== "");
  const name = last === undefined ? "value" : last;
  const base = isShortName(name) ? name : `${name}_value`;
  for (let number = 1; ; number++) {
    const free = number === 1 ? base : `${base}_${number}`;
    if (!usedNames.includes(free)) return free;
  }
}

/** What a person reads and types: `price` in a formula, `input.price` in code. */
export const writtenIn = (kind: "formula" | "code", name: string): string =>
  kind === "code" ? `input.${name}` : name;

/** Changes the name of a value everywhere in a formula or in code. */
export function renameIn(
  kind: "formula" | "code",
  text: string,
  from: string,
  to: string,
): string {
  const written = writtenIn(kind, from).replace(".", String.raw`\.`);
  return text.replace(
    new RegExp(`(?<!${LETTER}|\\.)${written}(?!${LETTER})`, "gu"),
    // A function, so that a $ in the name stays a $.
    () => writtenIn(kind, to),
  );
}
