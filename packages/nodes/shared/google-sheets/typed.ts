const NUMBER = /^-[\d.,]*\d%?$/;
const PADDED = /^0\d+$/;
/** A spreadsheet keeps 15 digits of a number, and shows zeros for the others. */
const LONG = /^\d{16,}$/;
/** An id such as `12E4`, which would become 120000. */
const POWER = /^\d+e\d+$/i;
/** A size or a house number such as `10-12`, which would become a day. */
const DAY_WITHOUT_YEAR = /^\d{1,2}[-/]\d{1,2}$/;

/**
 * Writes a value so that Google takes it as if somebody typed it: `500` is a
 * number, and `2026-01-31` a date. A text that typing would damage gets the
 * apostrophe that Sheets has for this, and does not show.
 *
 * Values come from strangers, such as the answers to a form, so none of them may
 * become a formula. A formula could send the rest of the sheet to a web address.
 */
export function asTyped(value: string): string {
  const text = value.trim();
  if (PADDED.test(text) || LONG.test(text)) return `'${text}`;
  if (POWER.test(text) || DAY_WITHOUT_YEAR.test(text)) return `'${text}`;
  const isFormula = /^[=+@']/.test(text);
  const isMinus = text.startsWith("-") && !NUMBER.test(text);
  return isFormula || isMinus ? `'${value}` : value;
}
