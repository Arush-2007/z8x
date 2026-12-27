/** A reference stays whole, also while somebody still writes it. */
const WORD = /(?:@<(?:(?!>@)[\s\S])*(?:>@|$)|[^,])+/g;

/** The words of a text such as `intern, internship`, as the steps read them. */
export const wordsIn = (text: string): string[] =>
  (text.match(WORD) ?? []).map((word) => word.trim()).filter(Boolean);

export const wordsAsText = (words: string[]): string =>
  words.filter((word) => word.trim() !== "").join(", ");

/** Without those that are there already. The steps ignore capital letters. */
export function withWords(words: string[], added: string[]): string[] {
  const all = [...words];
  for (const word of added) {
    const isNew = !all.some((w) => w.toLowerCase() === word.toLowerCase());
    if (isNew) all.push(word);
  }
  return all;
}
