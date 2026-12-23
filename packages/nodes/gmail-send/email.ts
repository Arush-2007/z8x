export interface Email {
  to: string[];
  subject: string;
  /** Plain text. */
  body: string;
}

/**
 * An email as mail servers pass it on (RFC 5322). Gmail adds the sender and the
 * date. Only ASCII may stand in it, so every other text is encoded. This also
 * keeps a value with a line break from adding lines of its own, such as “Bcc”.
 */
export function asMessage({ to, subject, body }: Email): string {
  return [
    // One address for each line, because a line has a longest length.
    `To: ${to.join(",\r\n ")}`,
    `Subject: ${inHeader(subject)}`,
    "MIME-Version: 1.0",
    "Content-Type: text/plain; charset=UTF-8",
    "Content-Transfer-Encoding: base64",
    "",
    ...(base64(body.replace(/\r\n?|\n/g, "\r\n")).match(/.{1,76}/g) ?? []),
  ].join("\r\n");
}

const base64 = (text: string) => Buffer.from(text, "utf8").toString("base64");

/** A line with an encoded word may have 76 characters, also the first one. */
const BYTES_PER_WORD = 39;

/** Short, plain texts stay as they are. Others become encoded words (RFC 2047). */
function inHeader(text: string): string {
  if (/^[\x20-\x7e]{0,60}$/.test(text) && !text.includes("=?")) return text;
  const words: string[] = [];
  let word = "";
  // By character, because one may not be cut in two.
  for (const character of text) {
    if (Buffer.byteLength(word + character) > BYTES_PER_WORD) {
      words.push(word);
      word = "";
    }
    word += character;
  }
  return [...words, word]
    .map((part) => `=?UTF-8?B?${base64(part)}?=`)
    .join("\r\n ");
}

/** A value from an earlier step may hold several, with commas between them. */
export const addressesIn = (text: string): string[] =>
  text
    .split(/[,;\n]/)
    .map((address) => address.trim())
    .filter((address) => address !== "");

/** Enough to catch a name or a phone number. Whether it exists, only Gmail finds out. */
export const isAddress = (text: string): boolean =>
  /^[\w.!#$%&'*+/=?^`{|}~-]+@[a-z0-9-]+(\.[a-z0-9-]+)+$/i.test(text);
