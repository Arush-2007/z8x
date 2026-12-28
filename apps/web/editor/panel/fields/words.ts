/** A reference stays whole, also while somebody still writes it. */
const WORD = /(?:@<(?:(?!>@)[\s\S])*(?:>@|$)|[^,])+/g;

/** The words of a text such as `intern, internship`, as the steps read them. */
export const wordsIn = (text: string): string[] =>
  (text.match(WORD) ?? []).map((word) => word.trim()).filter(Boolean);

/** Whether a reference in it has no end yet. It would take in every word after it. */
export const isUnfinished = (text: string): boolean =>
  wordsIn(`${text},x`).at(-1) !== "x";

export const wordsAsText = (words: string[]): string =>
  words.filter((word) => word.trim() !== "").join(", ");

/** The steps ignore capital letters. */
export const hasWord = (words: string[], word: string): boolean =>
  words.some((one) => one.toLowerCase() === word.toLowerCase());

/** Without those that are there already. */
export function withWords(words: string[], added: string[]): string[] {
  const all = [...words];
  for (const word of added) {
    if (!hasWord(all, word)) all.push(word);
  }
  return all;
}
