// Condition and Switch each have a copy of this file, because a node may import
// only `core` and its own folder. A test keeps the copies the same.
import { shown, z } from "@z8x/core/node-format";

/** The restraints do nothing for the operators that are left out. */
const restraint = (...values: string[]) => ({
  group: "Restraints",
  showWhen: { setting: "operator", values },
});

/** One question about a value. References in it are already filled in. */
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
        "greater_than",
        "less_than",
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
            equals: "Equals",
            not_equals: "Does not equal",
            greater_than: "Greater than",
            less_than: "Less than",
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
              "greater_than",
              "less_than",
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
