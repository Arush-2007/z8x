export interface Edit {
  value: string;
  /** Where the caret belongs afterwards. */
  caret: number;
}

/**
 * Deletes the selection, or else the single entry before the caret. The name of
 * a value counts as one entry, because half a name means nothing.
 */
export function applyBackspace(
  formula: string,
  { start, end }: { start: number; end: number },
  names: string[],
): Edit {
  if (start !== end) {
    return {
      value: formula.slice(0, start) + formula.slice(end),
      caret: start,
    };
  }
  if (start === 0) return { value: formula, caret: 0 };
  const [word = ""] =
    /[\p{L}\p{M}\p{N}_]+$/u.exec(formula.slice(0, start)) ?? [];
  const from = start - (names.includes(word) ? word.length : 1);
  return { value: formula.slice(0, from) + formula.slice(end), caret: from };
}

/**
 * What the one bracket key types: a closing one while a bracket before the caret
 * is open, otherwise an opening one.
 */
export function nextBracket(formula: string, caret: number): "(" | ")" {
  const before = formula.slice(0, caret);
  return before.split("(").length > before.split(")").length ? ")" : "(";
}
