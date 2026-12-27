import { firstEmail, firstLink, onlyDigits } from "./changes";
import { type DateFormat, formatDate } from "./format-date";

/** What people read for each thing that can be kept, in the order of the list. */
export const KEEP = {
  everything: "Everything",
  "letters-digits": "Only letters and digits",
  letters: "Only letters",
  digits: "Only digits",
  number: "The number",
  mobile: "A mobile number",
  email: "An email address",
  link: "A web address",
  date: "A date",
};
export type Keep = keyof typeof KEEP;

/**
 * Takes out what a value is about. Null when the text does not hold it, or when
 * nobody could be sure which part it is: a wrong number is worse than none.
 */
export function kept(
  value: {
    text: string;
    keep: Keep;
    dateFormat: DateFormat;
    dateOrder: "day-first" | "month-first";
  },
  timeZone: string,
): string | null {
  const { text, keep } = value;
  switch (keep) {
    case "everything":
      return text;
    case "letters-digits":
      return text.replace(/[^\p{L}\p{M}\p{N}]/gu, "");
    case "letters":
      return text.replace(/[^\p{L}\p{M}]/gu, "");
    case "digits":
      return onlyDigits(text);
    case "number":
      return theNumber(text);
    case "mobile":
      return mobileNumber(text);
    case "email":
      return firstEmail(text) || null;
    case "link":
      return firstLink(text) || null;
    case "date":
      return formatDate(value, timeZone);
  }
}

const MONEY = String.raw`(?:₹|Rs\.?|INR|USD|EUR|GBP|AED|[$€£])`;
/** Such as 1,69,614 or 169,614, but not 43,44, which may be two numbers. */
const IN_GROUPS = /^\d{1,3}(?:,\d{2,3})*,\d{3}$/;
/** After a number, these make it another one, or a place such as 2nd. */
const OTHER_NUMBER =
  /^\s*(?:k|l|lakhs?|lacs?|crores?|cr|hazaa?r|thousand|hundred|million|mn|billion|bn|st|nd|rd|th)(?!\p{L})/iu;
const NEGATIVE = new RegExp(
  String.raw`^(?:[-−]\s?${MONEY}?|₹\s?[-−])\s*$`,
  "iu",
);
/** The dash may belong to the number, or only stand between it and a word. */
const UNSURE_DASH = new RegExp(String.raw`(?:\s|${MONEY}\s?)[-−]$`, "iu");
/** Of a code such as A500. After a currency it is no code. */
const IN_A_WORD = /[\p{L}\p{M}]$/u;
const AFTER_MONEY = new RegExp(String.raw`(?<!\p{L})${MONEY}$`, "iu");

/**
 * The only number in a text, such as 169614 in `₹1,69,614.00` and 500 in
 * `Rs. 500/-`. Null for `1.5 lakh`, `2000+500` and every other text where the
 * digits alone would say something else than the person wrote.
 */
export function theNumber(text: string): string | null {
  const found = [...text.matchAll(/\d[\d,]*(?:\.\d+)?/g)];
  const [match] = found;
  if (!match || found.length > 1) return null;
  const before = text.slice(0, match.index);
  const after = text.slice(match.index + match[0].length);
  const [whole = "", part = ""] = match[0].replace(/,$/, "").split(".");
  if (whole.includes(",") && !IN_GROUPS.test(whole)) return null;
  if (OTHER_NUMBER.test(after)) return null;
  if (/(?:^|[^\p{L}])\.$/u.test(before)) return null;
  if (IN_A_WORD.test(before) && !AFTER_MONEY.test(before)) return null;

  const isNegative = NEGATIVE.test(before.trimStart());
  if (!isNegative && UNSURE_DASH.test(before)) return null;
  const digits = whole.replaceAll(",", "").replace(/^0+(?=\d)/, "");
  const decimals = part.replace(/0+$/, "");
  const number = decimals ? `${digits}.${decimals}` : digits;
  return isNegative && number !== "0" ? `-${number}` : number;
}

/** Ten digits, without the 0 or the +91 that people write in front. */
export function mobileNumber(text: string): string | null {
  const [, number] =
    onlyDigits(text).match(
      text.includes("+") ? /^910?(\d{10})$/ : /^(?:0{0,2}91)?0?(\d{10})$/,
    ) ?? [];
  return number ?? null;
}
