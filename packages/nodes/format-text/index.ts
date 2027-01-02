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
} from "./changes";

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
};
type Change = keyof typeof names;

const input = z
  .object({
    text: z.string("Write a text").meta(
      shown({
        title: "Text",
        description:
          "Type a text, or insert a reference to a previous node with the button “+ Field”.",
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
    "Write a text for the next steps. It is available downstream as text.",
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
  run: ({ items }) => ({
    items: items.map((item) => {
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

/** Null when the result would be too large. */
function changed({ text, change, ...how }: Input): string | null {
  switch (change) {
    case "none":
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
    case "shorten":
      return shorten(text, how.most);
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
