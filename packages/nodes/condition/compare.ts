// Condition and Switch each have a copy of this file, because a node may import
// only `core` and its own folder. A test keeps the copies the same.
import { z } from "@z8x/core/node-format";

/** One question about a value. References in it are already filled in. */
export const comparison = z.object({
  value: z.string("Choose the value to look at"),
  operator: z.enum(
    [
      "equals",
      "not_equals",
      "contains",
      "not_contains",
      "greater_than",
      "less_than",
      "is_empty",
      "is_not_empty",
    ],
    "Choose how to compare",
  ),
  compareTo: z.string("Write what to compare with, as text").default(""),
  ignoreCase: z.boolean().default(false),
  /** Each of these characters is left out of both sides, such as `₹,`. */
  ignoreCharacters: z.string().default(""),
  /** For equals and not_equals: `0001` is then the same as `1`. */
  asNumbers: z.boolean().default(false),
});
export type Comparison = z.infer<typeof comparison>;

/** Whether the answer is yes. */
export function matches(question: Comparison): boolean {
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
