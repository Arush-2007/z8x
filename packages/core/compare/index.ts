import { compareDates, readMoment, withoutRelativeDay } from "../dates";
import { PermanentError, shown, z } from "../node-format";

/** The restraints do nothing for the operators that are left out. */
const restraint = (...values: string[]) => ({
  group: "Restraints",
  showWhen: { setting: "operator", values },
});

/** For the panel, below what a value is compared with. */
export const COMPARE_TO_HELP =
  "Several words are written as intern, internship. A date is written as 2027-01-31 or 31 Jan 2027, or as today, 7 days ago or in 3 days.";

/**
 * One question about a value. References in it are already filled in. Every node
 * that compares uses this, so they all give the same answer.
 */
export const comparison = z.object({
  value: z.string("Choose the value to look at").meta(
    shown({
      title: "Field",
      field: {
        kind: "text",
        placeholder: "A fixed value, or @<HTTP_REQUEST_1.body>@",
      },
    }),
  ),
  operator: z
    .enum(
      [
        "equals",
        "not_equals",
        "contains",
        "not_contains",
        "has_word",
        "greater_than",
        "less_than",
        "before",
        "after",
        "is_empty",
        "is_not_empty",
      ],
      "Choose how to compare",
    )
    .meta(
      shown({
        title: "Operator",
        field: {
          kind: "choice",
          names: {
            contains: "Contains",
            not_contains: "Does not contain",
            has_word: "Has one of these words",
            equals: "Equals",
            not_equals: "Does not equal",
            greater_than: "Greater than",
            less_than: "Less than",
            before: "Is before the date",
            after: "Is after the date",
            is_empty: "Is empty",
            is_not_empty: "Is not empty",
          },
        },
      }),
    ),
  compareTo: z
    .string("Write what to compare with, as text")
    .default("")
    .meta(
      shown({
        title: "Value",
        description: COMPARE_TO_HELP,
        field: {
          kind: "text",
          placeholder: "A fixed value, or @<HTTP_REQUEST_1.body>@",
          showWhen: {
            setting: "operator",
            values: [
              "equals",
              "not_equals",
              "contains",
              "not_contains",
              "has_word",
              "greater_than",
              "less_than",
              "before",
              "after",
            ],
          },
        },
      }),
    ),
  ignoreCase: z
    .boolean()
    .default(false)
    .meta(
      shown({
        title: "Ignore case",
        field: {
          kind: "yes-no",
          ...restraint("equals", "not_equals", "contains", "not_contains"),
        },
      }),
    ),
  /** For equals and not_equals: `0001` is then the same as `1`. */
  asNumbers: z
    .boolean()
    .default(false)
    .meta(
      shown({
        title: "Compare as number",
        description: "(0001 = 1)",
        field: { kind: "yes-no", ...restraint("equals", "not_equals") },
      }),
    ),
  /** Each of these characters is left out of both sides, such as `₹,`. */
  ignoreCharacters: z
    .string()
    .default("")
    .meta(
      shown({
        title: "Neglect characters",
        description:
          "Any character typed here (a space included) is stripped from both sides before comparing.",
        field: {
          kind: "text",
          placeholder: "e.g. - / space",
          ...restraint(
            "equals",
            "not_equals",
            "contains",
            "not_contains",
            "greater_than",
            "less_than",
          ),
        },
      }),
    ),
});
export type Comparison = z.infer<typeof comparison>;

/**
 * Whether the answer is yes. Throws a `PermanentError` for a date that cannot be
 * read, because a wrong “no” would go unnoticed.
 *
 * @param timeZone the workspace's own, which decides what day it is
 */
export function matches(
  question: Comparison,
  timeZone: string,
  now = new Date(),
): boolean {
  const { operator, value } = question;
  switch (operator) {
    case "equals":
      return isEqual(question);
    case "not_equals":
      return !isEqual(question);
    case "contains":
      return contains(question);
    case "not_contains":
      return !contains(question);
    case "has_word":
      return hasWord(question);
    case "before":
      return daysApart(question, timeZone, now) < 0;
    case "after":
      return daysApart(question, timeZone, now) > 0;
    case "greater_than":
      return difference(question) > 0;
    case "less_than":
      return difference(question) < 0;
    case "is_empty":
      return isEmpty(value);
    case "is_not_empty":
      return !isEmpty(value);
  }
}

function isEqual(question: Comparison): boolean {
  if (question.asNumbers) {
    const [a, b] = numbersIn(question);
    // Long whole numbers, such as ids, are compared digit by digit. As ordinary
    // numbers, two different ones could look the same.
    if (/^[+-]?\d+$/.test(a) && /^[+-]?\d+$/.test(b)) {
      return BigInt(a) === BigInt(b);
    }
    const apart = difference(question);
    if (!Number.isNaN(apart)) return apart === 0;
  }
  const [a, b] = textsIn(question);
  return a === b;
}

/** Nothing contains an empty text: it usually comes from a missing field. */
function contains(question: Comparison): boolean {
  const [text, part] = textsIn(question);
  return part !== "" && text.includes(part);
}

/**
 * Looks for whole words, so “intern” is not found in “International”. Capital and
 * small letters are the same. A word may be several, such as “data science”.
 */
function hasWord({ value, compareTo }: Comparison): boolean {
  const words = compareTo
    .split(",")
    .map((word) => oneSpace(word).replace(/[\\^$.*+?()[\]{}|]/g, "\\$&"))
    .filter((word) => word !== "");
  if (words.length === 0) return false;
  const letter = String.raw`[\p{L}\p{M}\p{N}]`;
  return new RegExp(
    `(?<!${letter})(?:${words.join("|")})(?!${letter})`,
    "iu",
  ).test(oneSpace(value));
}

const oneSpace = (text: string) => text.trim().replace(/\s+/g, " ");

/**
 * Below 0 when the value is the earlier date. Not a number when either side is
 * empty, such as a deadline that nobody has written yet, so neither is earlier.
 */
function daysApart(
  { value, compareTo }: Comparison,
  timeZone: string,
  now: Date,
): number {
  if (value.trim() === "" || compareTo.trim() === "") return Number.NaN;
  const other = withoutRelativeDay(compareTo, timeZone, now);
  for (const text of [value, other]) {
    if (readMoment(text, timeZone)) continue;
    throw new PermanentError(
      `“${text.slice(0, 100)}” is not a date that can be read. Write it like 2027-01-31 or 31 Jan 2027`,
    );
  }
  return compareDates(value, other, timeZone) ?? Number.NaN;
}

/** Not a number when either side is not one, so neither is larger. */
function difference(question: Comparison): number {
  const [a, b] = numbersIn(question).map((text) =>
    // `Number("")` is 0, but a missing value is not a small number.
    text === "" ? Number.NaN : Number(text),
  ) as [number, number];
  return a === b ? 0 : a - b;
}

/** An empty list is filled in as `[]`. */
function isEmpty(value: string): boolean {
  return ["", "[]"].includes(value.trim());
}

function textsIn(question: Comparison): [string, string] {
  return bothSides(question, (text) => {
    const kept = without(text, question.ignoreCharacters);
    return question.ignoreCase ? kept.toLowerCase() : kept;
  });
}

/** Never leaves out a sign or a decimal point, because that changes the number. */
function numbersIn(question: Comparison): [string, string] {
  const ignored = question.ignoreCharacters.replace(/[-+.]/g, "");
  return bothSides(question, (text) => without(text, ignored).trim());
}

const bothSides = (
  { value, compareTo }: Comparison,
  change: (text: string) => string,
): [string, string] => [change(value), change(compareTo)];

const without = (text: string, characters: string) =>
  [...text].filter((character) => !characters.includes(character)).join("");
