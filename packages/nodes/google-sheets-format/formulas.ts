import { letterOf } from "@z8x/core/columns";
import type { Question } from "@z8x/core/compare";
import { readDate } from "@z8x/core/dates";
import { columnAt, FIRST_ROW } from "../shared/google-sheets/table";

/** A question about one column, such as “Status equals New”. */
export type Condition = Question & { column: string };

const RELATIVE = /^(?:today|tomorrow|yesterday|\d+ days? ago|in \d+ days?)$/i;
/** More digits than a spreadsheet can tell apart. */
const MOST_DIGITS = 15;

/** A text inside a formula. */
export const literal = (text: string) => `"${text.replaceAll('"', '""')}"`;

const cellOf = (columns: readonly string[], name: string) =>
  `$${letterOf(columnAt(columns, name))}${FIRST_ROW}`;

/** Whether the row holds anything. Otherwise “is empty” would colour a whole empty tab. */
export const isFilled = (columns: readonly string[]) =>
  `COUNTA($A${FIRST_ROW}:$${letterOf(columns.length - 1)}${FIRST_ROW})>0`;

/**
 * Asks the same as `ask` in `core/compare`, but in Google's own language. Google
 * moves the row number along for every other row. One difference is wanted: Google
 * knows the number and the date in a cell, also when it shows `₹5,000`.
 */
export function formulaOf(
  condition: Condition,
  columns: readonly string[],
): string {
  const cell = cellOf(columns, condition.column);
  // What the cell shows, as every other step sees it.
  const text = `TO_TEXT(${cell})`;
  const { operator, compareTo, ignoreCase, ignoreCharacters } = condition;
  const [left, right] = [text, literal(compareTo)].map((side) => {
    const kept = without(side, ignoreCharacters);
    return ignoreCase ? `LOWER(${kept})` : kept;
  });
  // A value that cannot be read as a number makes an error, and so a no.
  const number = numberIn(cell, text, ignoreCharacters);
  const comparesNumber = (sign: string) =>
    `IFERROR(${number}${sign}${numberOf(condition)},FALSE)`;
  const equals = () => {
    const same = `EXACT(${left},${right})`;
    return condition.asNumbers && numberOf(condition) !== null
      ? `OR(${comparesNumber("=")},${same})`
      : same;
  };
  const contains = `ISNUMBER(FIND(${right},${left}))`;
  const isEmpty = `REGEXMATCH(TRIM(${text}),${literal(String.raw`^(\[\])?$`)})`;
  const comparesDate = (sign: string) =>
    `IFERROR(IF(ISDATE(${cell}),INT(${cell}),DATEVALUE(${text}))${sign}${dayIn(compareTo)},FALSE)`;

  switch (operator) {
    case "equals":
      return equals();
    case "not_equals":
      return `NOT(${equals()})`;
    case "contains":
      return contains;
    case "not_contains":
      return `NOT(${contains})`;
    case "has_word":
      return `REGEXMATCH(TRIM(${text}),${literal(patternOf(compareTo))})`;
    case "greater_than":
      return comparesNumber(">");
    case "less_than":
      return comparesNumber("<");
    case "before":
      return comparesDate("<");
    case "after":
      return comparesDate(">");
    case "is_empty":
      return isEmpty;
    case "is_not_empty":
      return `NOT(${isEmpty})`;
  }
}

/** Says why a rule cannot ask this, or gives null. Other steps would ask it and get a no. */
export function problemOf(condition: Question): string | null {
  const { operator, compareTo, ignoreCharacters } = condition;
  switch (operator) {
    case "is_empty":
    case "is_not_empty":
      return null;
    case "greater_than":
    case "less_than":
      return numberOf(condition) === null ? "Write a number" : null;
    case "before":
    case "after":
      if (RELATIVE.test(compareTo.trim())) return null;
      // A rule compares days, so the time zone does not matter.
      return readDate(compareTo, "UTC", new Date())?.moment === null
        ? null
        : "Write a day, such as 2027-01-31, today or 7 days ago";
    case "has_word":
      return wordsIn(compareTo).length === 0 ? "Write a word" : null;
    default:
      if (withoutThese(compareTo, ignoreCharacters) === "") {
        return "Write what to compare with";
      }
      return condition.asNumbers && isTooLong(condition)
        ? "A rule can't compare a number with more than 15 digits. Switch off “Compare as number”"
        : null;
  }
}

/** The names of the columns in a formula, such as `[TOTAL AMOUNT]`. */
export const columnsIn = (formula: string): string[] =>
  partsOf(formula).flatMap(({ column }) => column ?? []);

/** A person's own formula, with the cells of row 2 in place of the names. */
export const withCells = (formula: string, columns: readonly string[]) =>
  partsOf(formula)
    .map(({ text, column }) =>
      column === undefined ? text : cellOf(columns, column),
    )
    .join("")
    .trim()
    .replace(/^=/, "");

/** A name inside quotation marks is a text, and stays as it is. */
const partsOf = (formula: string): { text: string; column?: string }[] =>
  [...formula.matchAll(/"[^"]*"?|\[([^\]]*)\]|[^"[]+|\[/g)].map(
    ([text, column]) => ({ text, column }),
  );

const without = (formula: string, characters: string) =>
  [...new Set(characters)].reduce(
    (inner, character) => `SUBSTITUTE(${inner},${literal(character)},"")`,
    formula,
  );

const withoutThese = (text: string, characters: string) =>
  [...text].filter((character) => !characters.includes(character)).join("");

/** Never leaves out a sign or a decimal point, because that changes the number. */
const ignoredInNumbers = (characters: string) =>
  characters.replace(/[-+.]/g, "");

/** The number that a question compares with, or null when it is none. */
function numberOf(question: Question): number | null {
  const text = withoutThese(
    question.compareTo,
    ignoredInNumbers(question.ignoreCharacters),
  ).trim();
  const number = Number(text);
  return text === "" || !Number.isFinite(number) || isTooLong(question)
    ? null
    : number;
}

const isTooLong = ({ compareTo, ignoreCharacters }: Question) =>
  /^[+-]?\d+$/.test(withoutThese(compareTo, ignoreCharacters).trim()) &&
  compareTo.replace(/\D/g, "").replace(/^0+/, "").length > MOST_DIGITS;

/** The number in a cell, also when somebody stored it as a text. */
const numberIn = (cell: string, text: string, characters: string) =>
  `IF(ISNUMBER(${cell}),${cell},VALUE(REGEXEXTRACT(TRIM(${without(
    text,
    ignoredInNumbers(characters),
  )}),${literal(String.raw`^[+-]?\d*\.?\d+$`)})))`;

/** `today` stays a formula, so the rule is right tomorrow too. */
function dayIn(text: string): string {
  const words = text.trim().toLowerCase();
  if (RELATIVE.test(words)) {
    const days = Number(/\d+/.exec(words)?.[0] ?? (words === "today" ? 0 : 1));
    return words === "yesterday" || words.endsWith("ago")
      ? `TODAY()-${days}`
      : `TODAY()+${days}`;
  }
  const day = new Date(readDate(text, "UTC", new Date())?.day ?? Number.NaN);
  return `DATE(${day.getUTCFullYear()},${day.getUTCMonth() + 1},${day.getUTCDate()})`;
}

const wordsIn = (text: string) =>
  text
    .split(",")
    .map((word) => word.normalize("NFC").trim().replace(/\s+/g, " "))
    .filter((word) => word !== "");

function patternOf(compareTo: string): string {
  const words = wordsIn(compareTo).map((word) =>
    word.replace(/[\\^$.*+?()[\]{}|]/g, "\\$&"),
  );
  // Google knows no `\p{L}`. These are the letters of all languages, without the
  // signs between them.
  const letter = String.raw`a-z0-9\x{00C0}-\x{1FFF}\x{2C00}-\x{10FFFF}`;
  return `(?i)(^|[^${letter}])(${words.join("|")})($|[^${letter}])`;
}
