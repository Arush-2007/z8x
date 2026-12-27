/**
 * What can be done with a text. The texts come from forms, emails and web pages,
 * so each of these takes time that grows only with the length of the text.
 */

export const oneLine = (text: string) => text.replace(/\s+/g, " ").trim();

/** At the ends and between words. The lines stay. */
export const withoutExtraSpaces = (text: string) =>
  text.replace(/[^\S\r\n]+/g, " ").trim();

/** RAVI o'neil becomes Ravi O'neil. */
export const eachWord = (text: string) =>
  text.replace(/[\p{L}\p{N}][\p{L}\p{M}\p{N}'’]*/gu, (word) =>
    firstUpper(word.toLowerCase()),
  );

/** The rest stays as it is, because it may hold names. */
export const firstLetter = (text: string) =>
  text.replace(/^\s*\p{L}/u, (start) => start.toUpperCase());

const firstUpper = (word: string) =>
  word.replace(/^\p{L}/u, (letter) => letter.toUpperCase());

/** At most so many characters as a person counts them, with “…” as the last. */
export function shorten(text: string, most: number): string {
  let count = 0;
  let end = 0;
  for (const { index, segment } of new Intl.Segmenter().segment(text)) {
    count++;
    if (count > most) return `${text.slice(0, end).trimEnd()}…`;
    if (count < most) end = index + segment.length;
  }
  return text;
}

/** Null when the result would be larger than this. Both texts are plain. */
export function replaceAll(
  text: string,
  {
    find,
    replaceWith,
    most,
  }: { find: string; replaceWith: string; most: number },
): string | null {
  const parts = text.split(find);
  const grows = replaceWith.length - find.length;
  if (text.length + (parts.length - 1) * grows > most) return null;
  return parts.join(replaceWith);
}

/** Such as +91 98765-43210, which becomes 919876543210. */
export const onlyDigits = (text: string) => text.replace(/[^0-9]/g, "");

/** Not inside a word or another number, such as the 5 of order-5. */
const ALONE = String.raw`(?<![\p{L}\p{N}]-?|\p{N}[.,])`;
/** Many people write Rs500, although other words may not touch a number. */
const AFTER_MONEY = String.raw`(?<=(?<!\p{L})(?:Rs|INR|USD|EUR|GBP|AED))`;
/** Such as 1,20,000 or 120,000. The last group always has three digits. */
const WITH_COMMAS = String.raw`\d{1,3}(?:,\d{2,3})*,\d{3}(?!\d)`;
const NUMBER = new RegExp(
  String.raw`(?:${ALONE}-?|${AFTER_MONEY})(?:${WITH_COMMAS}|\d+)(?:\.\d+)?`,
  "iu",
);

/** Without the commas of thousands or lakhs, so that a formula can use it. */
export function firstNumber(text: string): string {
  const [found = ""] = text.match(NUMBER) ?? [];
  return found.replaceAll(",", "");
}

export function firstEmail(text: string): string {
  for (const word of text.split(/[\s<>()[\]"“”,;:]+/)) {
    const [before = "", after = "", ...more] = word.split("@");
    // An apostrophe can belong to the name. Without it, o'neil@example.com would
    // become the address of somebody else.
    const name = before.replace(/^['‘’]+/, "");
    const [host = ""] = after.match(/^[\p{L}\p{M}\p{N}.-]+/u) ?? [];
    const site = withoutEnd(host, ".-");
    const parts = site.split(".");
    // With a slash it is a link to a profile, such as medium.com/@ravi.kumar.
    const isName = name !== "" && !name.includes("/") && more.length === 0;
    if (isName && parts.length > 1 && !parts.includes(""))
      return `${name}@${site}`;
  }
  return "";
}

export function firstLink(text: string): string {
  const [found = ""] = text.match(/https?:\/\/[^\s<>"“”]+/i) ?? [];
  return withoutEnd(found, ".,;:!?)]'");
}

/** The sentence around an address often ends right behind it. */
function withoutEnd(text: string, characters: string): string {
  let end = text.length;
  while (end > 0 && characters.includes(text.charAt(end - 1))) end--;
  return text.slice(0, end);
}

/** The hyphens and dashes that other programs write count as hyphens as well. */
export function withoutCharacters(
  text: string,
  leaveOut: {
    noSpaces: boolean;
    noHyphens: boolean;
    noDots: boolean;
    noSlashes: boolean;
    noUnderscores?: boolean;
    noCharacters: string;
  },
): string {
  let left = text;
  if (leaveOut.noSpaces) left = left.replace(/\s/g, "");
  if (leaveOut.noHyphens) left = left.replace(/\p{Pd}/gu, "");
  if (leaveOut.noDots) left = left.replaceAll(".", "");
  if (leaveOut.noSlashes) left = left.replace(/[/\\]/g, "");
  if (leaveOut.noUnderscores) left = left.replaceAll("_", "");
  const others = new Set(leaveOut.noCharacters);
  if (others.size === 0) return left;
  return Array.from(left)
    .filter((character) => !others.has(character))
    .join("");
}
