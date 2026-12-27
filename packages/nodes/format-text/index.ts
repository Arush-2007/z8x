import { limits } from "@z8x/core/limits";
import { defineNode, PermanentError, shown, z } from "@z8x/core/node-format";
import {
  eachWord,
  firstEmail,
  firstLetter,
  firstLink,
  firstNumber,
  oneLine,
  onlyDigits,
  replaceAll,
  shorten,
  withoutCharacters,
} from "./changes";
import { DATE_FORMATS, type DateFormat, formatDate } from "./format-date";

/** What people read for each change, in the order of the list. */
const names = {
  none: "Leave as it is",
  upper: "UPPER CASE",
  lower: "lower case",
  words: "First Letter Of Each Word",
  sentence: "First letter of the text",
  trim: "Remove spaces at both ends",
  "one-line": "Remove line breaks and extra spaces",
  replace: "Find and replace",
  shorten: "Shorten",
  email: "Take out the first email address",
  link: "Take out the first web address",
  number: "Take out the first number",
  digits: "Keep only the digits",
  date: "Change the format of a date",
};
type Change = keyof typeof names;

/** Nothing is left out of a date, because its format says what stands in it. */
const leaveOut = {
  group: "Characters to leave out",
  showWhen: {
    setting: "change",
    values: Object.keys(names).filter((change) => change !== "date"),
  },
};
const noneOf = (characters: string) =>
  z
    .boolean()
    .default(false)
    .meta(
      shown({
        title: `Leave out ${characters}`,
        field: { kind: "yes-no", ...leaveOut },
      }),
    );
const onlyForDates = {
  showWhen: { setting: "change", values: ["date"] },
};

const input = z
  .object({
    text: z.string("Write a text").meta(
      shown({
        title: "Text",
        description:
          "Type a text, or insert a reference to a previous node with the { } button.",
        field: {
          kind: "long-text",
          placeholder: "Hello @<GOOGLE_FORM_1.responses.Name>@",
        },
      }),
    ),
    change: z
      .enum(Object.keys(names) as Change[], "Choose a change from the list")
      .default("none")
      .meta(shown({ title: "Change", field: { kind: "choice", names } })),
    find: z
      .string("Write the text to find")
      .default("")
      .meta(
        shown({
          title: "Find",
          description: "Capital and small letters must be the same.",
          field: {
            kind: "text",
            showWhen: { setting: "change", values: ["replace"] },
          },
        }),
      ),
    replaceWith: z
      .string("Write the new text")
      .default("")
      .meta(
        shown({
          title: "Replace with",
          description: "Leave it empty to remove what was found.",
          field: {
            kind: "text",
            showWhen: { setting: "change", values: ["replace"] },
          },
        }),
      ),
    most: z.coerce
      .number("The longest length must be a number")
      .int("The longest length must be a whole number")
      .min(1, "The longest length must be at least 1")
      .default(100)
      .meta(
        shown({
          title: "Longest length",
          description: "In characters. A longer text ends with “…”.",
          field: {
            kind: "number",
            showWhen: { setting: "change", values: ["shorten"] },
          },
        }),
      ),
    dateFormat: z
      .enum(Object.keys(DATE_FORMATS) as DateFormat[], "Choose a format")
      .default("d/m/yyyy")
      .meta(
        shown({
          title: "Write it as",
          description:
            "It reads dates such as 31 January 2026, 31 Jan 2026, 2026-01-31 and 31/01/2026. A time is left out.",
          field: { kind: "choice", names: DATE_FORMATS, ...onlyForDates },
        }),
      ),
    dateOrder: z
      .enum(["day-first", "month-first"], "Choose what comes first")
      .default("day-first")
      .meta(
        shown({
          title: "A date such as 02/03/2026 is",
          field: {
            kind: "choice",
            names: {
              "day-first": "2 March, the day comes first",
              "month-first": "3 February, the month comes first",
            },
            ...onlyForDates,
          },
        }),
      ),
    noSpaces: noneOf("spaces"),
    noHyphens: noneOf("hyphens"),
    noDots: noneOf("dots"),
    noSlashes: noneOf("slashes"),
    noCharacters: z
      .string("Write the characters")
      .default("")
      .meta(
        shown({
          title: "Leave out also",
          description: "Each character typed here is left out.",
          field: { kind: "text", placeholder: "e.g. ( ) +", ...leaveOut },
        }),
      ),
    ifEmpty: z
      .string("Write a text")
      .default("")
      .meta(
        shown({
          title: "If the result is empty",
          description:
            "Used instead, such as when a form was left blank or no email address was found.",
          field: { kind: "text", group: "More options" },
        }),
      ),
  })
  .refine(({ change, find }) => change !== "replace" || find !== "", {
    path: ["find"],
    error: "Write the text to find",
  })
  .describe(
    "Write a text for the next steps, or clean up a value so that it is easier to compare. It is available downstream as text.",
  );
type Input = z.infer<typeof input>;

/**
 * The example node. Its text can mix words with references to earlier steps,
 * which the engine fills in before the node runs.
 */
export default defineNode({
  type: "format-text",
  version: 1,
  name: "Format text",
  description: "Write a text with values from earlier steps, and change it",
  icon: "case-sensitive",
  input,
  output: z.object({ text: z.string().meta(shown({ title: "Text" })) }),
  dashboard: {
    about: "Text",
    lines: [{ label: "Written", text: "Text written" }],
    content: {
      kind: "text",
      field: "text",
      one: "text",
      many: "texts",
      title: "{items|text|texts} written",
    },
    numbers: [{ count: "items", one: "text written", many: "texts written" }],
  },
  sideEffect: "none",
  run: ({ items, tools }) => ({
    items: items.map((item) => {
      if (item.input.change === "date" && item.input.text.trim()) {
        const date = formatDate(item.input, tools.timeZone);
        return date === null
          ? item.fail(new PermanentError(notADate(item.input.text)))
          : item.output({ text: date });
      }
      const text = changed(item.input);
      if (text === null) {
        return item.fail(
          new PermanentError(
            `The text would be longer than ${limits.charactersPerFormattedText} characters after replacing`,
          ),
        );
      }
      return item.output({
        text: text.trim() ? text : item.input.ifEmpty || text,
      });
    }),
  }),
});

const notADate = (text: string) =>
  `“${text.trim().slice(0, 100)}” is not a date that can be read. Write it like 31 Jan 2026 or 31/01/2026`;

/** Null when the result would be too large. */
function changed(input: Input): string | null {
  // What is left out does not count for the longest length.
  if (input.change === "shorten") {
    return shorten(withoutCharacters(input.text, input), input.most);
  }
  // A change may need them, such as the spaces between words.
  const text = afterChange(input);
  return text === null ? null : withoutCharacters(text, input);
}

function afterChange({ text, change, ...how }: Input): string | null {
  switch (change) {
    case "none":
    case "shorten":
    // Only an empty one comes here.
    case "date":
      return text;
    case "upper":
      return text.toUpperCase();
    case "lower":
      return text.toLowerCase();
    case "words":
      return eachWord(text);
    case "sentence":
      return firstLetter(text);
    case "trim":
      return text.trim();
    case "one-line":
      return oneLine(text);
    case "replace":
      return replaceAll(text, {
        ...how,
        most: limits.charactersPerFormattedText,
      });
    case "email":
      return firstEmail(text);
    case "link":
      return firstLink(text);
    case "number":
      return firstNumber(text);
    case "digits":
      return onlyDigits(text);
  }
}
