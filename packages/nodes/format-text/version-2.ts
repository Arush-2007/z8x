import { limits } from "@z8x/core/limits";
import { defineNode, PermanentError, shown, z } from "@z8x/core/node-format";
import {
  eachWord,
  replaceAll,
  shorten,
  withoutCharacters,
  withoutExtraSpaces,
} from "./changes";
import { DATE_FORMATS, type DateFormat } from "./format-date";
import { KEEP, type Keep, kept } from "./keep";

const MUST_BE = {
  anything: { name: "Anything", what: "", pattern: /^/ },
  "whole-number": {
    name: "A whole number",
    what: "a whole number",
    pattern: /^-?\d+$/,
  },
  number: { name: "A number", what: "a number", pattern: /^-?\d+(\.\d+)?$/ },
  letters: {
    name: "Only letters",
    what: "only letters",
    pattern: /^[\p{L}\p{M}\s]+$/u,
  },
  "letters-digits": {
    name: "Only letters and digits",
    what: "only letters and digits",
    pattern: /^[\p{L}\p{M}\p{N}\s]+$/u,
  },
};
type MustBe = keyof typeof MUST_BE;

/** What a value that does not hold it is said to miss. */
const WHAT: Partial<Record<Keep, string>> = {
  number: "one clear number",
  mobile: "a mobile number of ten digits",
  email: "an email address",
  link: "a web address",
  date: "a date that can be read, such as 31 Jan 2026",
};

const onlyFor = (...values: Keep[]) => ({
  showWhen: { setting: "keep", values },
});
const leaveOut = { group: "Leave out", ...onlyFor("everything") };
const noneOf = (characters: string) =>
  z
    .boolean()
    .default(false)
    .meta(
      shown({
        title: characters,
        field: { kind: "yes-no", ...leaveOut },
      }),
    );
const more = { group: "More options" };

const value = z
  .object({
    /** So that later steps can follow a new name. */
    id: z.string().optional(),
    name: z
      .string("Name each value")
      .trim()
      .min(1, "Name each value")
      .regex(/^[^<>\r\n]*$/, "A name cannot have < or >")
      .meta(
        shown({
          title: "Name",
          description: "The next steps find the value by this name.",
          field: { kind: "text", placeholder: "e.g. VEHICLE NO" },
        }),
      ),
    text: z.string("Write a text").meta(
      shown({
        title: "Text",
        description:
          "Type a text, or insert a reference to a previous node with the { } button.",
        field: {
          kind: "long-text",
          placeholder: "@<GOOGLE_FORM_1.responses.Vehicle number>@",
        },
      }),
    ),
    letters: z
      .enum(["as-written", "upper", "lower", "words"], "Choose the letters")
      .default("as-written")
      .meta(
        shown({
          title: "Letters",
          field: {
            kind: "choice",
            names: {
              "as-written": "As written",
              upper: "UPPER CASE",
              lower: "lower case",
              words: "First Letter Of Each Word",
            },
            ...onlyFor("everything", "letters-digits", "letters", "email"),
          },
        }),
      ),
    keep: z
      .enum(Object.keys(KEEP) as Keep[], "Choose what to keep")
      .default("everything")
      .meta(
        shown({
          title: "Keep only",
          field: {
            kind: "choice",
            names: KEEP,
            hints: {
              "letters-digits": "RJ-14 AB 1234 becomes RJ14AB1234.",
              number: "₹ 1,69,614.00 and Rs. 169614/- become 169614.",
              mobile: "Ten digits, without the 0 or +91 in front.",
            },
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
          field: { kind: "choice", names: DATE_FORMATS, ...onlyFor("date") },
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
            ...onlyFor("date"),
          },
        }),
      ),
    noSpaces: noneOf("Spaces"),
    noHyphens: noneOf("Hyphens"),
    noDots: noneOf("Dots"),
    noSlashes: noneOf("Slashes"),
    noUnderscores: noneOf("Underscores"),
    noCharacters: z
      .string("Write the characters")
      .default("")
      .meta(
        shown({
          title: "Other characters",
          description: "Each character typed here is left out.",
          field: { kind: "text", placeholder: "e.g. ( ) +", ...leaveOut },
        }),
      ),
    mustBe: z
      .enum(Object.keys(MUST_BE) as MustBe[], "Choose what it must be")
      .default("anything")
      .meta(
        shown({
          title: "Must be",
          description:
            "What the value has to be after the changes. Spaces are fine between letters, and an empty value always fits.",
          field: {
            kind: "choice",
            names: Object.fromEntries(
              Object.entries(MUST_BE).map(([id, { name }]) => [id, name]),
            ),
          },
        }),
      ),
    ifUnfit: z
      .enum(["keep", "empty", "stop"], "Choose what happens")
      .default("keep")
      .meta(
        shown({
          title: "If it does not fit",
          description:
            "Such as 1.5 lakh where a number is kept, or nine digits for a mobile number.",
          field: {
            kind: "choice",
            names: {
              keep: "Keep it as written",
              empty: "Leave it empty",
              stop: "Stop the run",
            },
          },
        }),
      ),
    find: z
      .string("Write the text to find")
      .default("")
      .meta(
        shown({
          title: "Find",
          description:
            "Replaced after the changes above. Capital and small letters must be the same.",
          field: { kind: "text", ...more },
        }),
      ),
    replaceWith: z
      .string("Write the new text")
      .default("")
      .meta(
        shown({
          title: "Replace with",
          description: "Leave it empty to remove what was found.",
          field: { kind: "text", ...more },
        }),
      ),
    most: z.coerce
      .number("The longest length must be a number")
      .int("The longest length must be a whole number")
      .min(1, "The longest length must be at least 1")
      .optional()
      .meta(
        shown({
          title: "Longest length",
          description: "In characters. A longer text ends with “…”.",
          field: { kind: "number", placeholder: "Any length", ...more },
        }),
      ),
    ifEmpty: z
      .string("Write a text")
      .default("")
      .meta(
        shown({
          title: "If the result is empty",
          description: "Used instead, such as when a form was left blank.",
          field: { kind: "text", ...more },
        }),
      ),
  })
  .refine(({ find, replaceWith }) => find !== "" || replaceWith === "", {
    path: ["find"],
    error: "Write the text to find",
  });
type Value = z.infer<typeof value>;

const plain = (name: string) => name.trim().toLowerCase();

const input = z
  .object({
    values: z
      .array(value, "Add at least one value")
      .min(1, "Add at least one value")
      .meta(
        shown({
          title: "Values",
          field: { kind: "list", itemName: "value", idSetting: "id" },
        }),
      ),
  })
  .superRefine(({ values }, problems) => {
    const names = values.map(({ name }) => plain(name));
    for (const [index, name] of names.entries()) {
      if (names.indexOf(name) === index) continue;
      problems.addIssue({
        code: "custom",
        path: ["values", index, "name"],
        message: "Another value has this name. Give each its own",
      });
    }
  })
  .describe(
    "Clean up values before they are saved or compared, such as names, vehicle numbers and amounts. The next steps use each one by its name. Extra spaces are always removed.",
  );

/**
 * Writes texts and cleans up values, any number in one step. A text can mix
 * words with references to earlier steps, which the engine fills in before.
 */
export default defineNode({
  type: "format-text",
  version: 2,
  name: "Format text",
  description: "Clean up values from earlier steps, or write new texts",
  icon: "case-sensitive",
  input,
  output: z.object({
    values: z
      .record(z.string(), z.string())
      .meta(shown({ title: "Values", namesFrom: "values.name" })),
  }),
  dashboard: {
    about: "Text",
    lines: [{ label: "Written", text: "Values written" }],
    content: {
      kind: "rows",
      field: "values",
      one: "item",
      many: "items",
      title: "{items|item|items} written",
    },
    numbers: [{ count: "items", one: "item written", many: "items written" }],
  },
  sideEffect: "none",
  run: ({ items, tools }) => ({
    items: items.map((item) => {
      const values: Record<string, string> = {};
      let room = limits.charactersPerFormattedText;
      for (const value of item.input.values) {
        const result = cleaned(value, { most: room, timeZone: tools.timeZone });
        if ("problem" in result) {
          return item.fail(
            new PermanentError(`“${value.name}”: ${result.problem}`),
          );
        }
        room -= result.text.length;
        values[value.name] = result.text;
      }
      return item.output({ values });
    }),
  }),
});

function cleaned(
  value: Value,
  { most, timeZone }: { most: number; timeZone: string },
): { text: string } | { problem: string } {
  const orIfEmpty = (text: string) => ({
    text: text.trim() ? text : value.ifEmpty || text,
  });
  // Such as a question that was left blank. There is nothing that could fit.
  if (value.text.trim() === "") return orIfEmpty("");

  const doesNotFit = (what: string) =>
    ({
      keep: { text: value.text },
      empty: orIfEmpty(""),
      stop: {
        problem: `“${value.text.trim().slice(0, 100)}” is not ${what}`,
      },
    })[value.ifUnfit];

  const found = kept(value, timeZone);
  if (found === null) return doesNotFit(WHAT[value.keep] ?? "as expected");
  const written = inLetters(found, value.letters);
  // Leaving out the dash of “S - P” leaves two spaces.
  const rest = withoutExtraSpaces(
    value.keep === "everything" ? withoutCharacters(written, value) : written,
  );
  const text = value.find === "" ? rest : replaceAll(rest, { ...value, most });
  if (text === null || text.length > most) {
    return {
      problem: `The texts would be longer than ${limits.charactersPerFormattedText} characters together`,
    };
  }
  const { pattern, what } = MUST_BE[value.mustBe];
  if (text.trim() !== "" && !pattern.test(text)) return doesNotFit(what);
  return orIfEmpty(value.most ? shorten(text, value.most) : text);
}

function inLetters(text: string, letters: Value["letters"]): string {
  switch (letters) {
    case "as-written":
      return text;
    case "upper":
      return text.toUpperCase();
    case "lower":
      return text.toLowerCase();
    case "words":
      return eachWord(text);
  }
}
