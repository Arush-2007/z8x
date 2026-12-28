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

/** Taking a dot out of a number or an address would make it another one. */
const CAN_LEAVE_OUT: Keep[] = [
  "everything",
  "letters-digits",
  "letters",
  "digits",
  "date",
];
/** Any text holds these, though perhaps none of them. */
const ALWAYS_FITS: Keep[] = [
  "everything",
  "letters-digits",
  "letters",
  "digits",
];

const LEAVE_OUT = {
  spaces: "Spaces",
  hyphens: "Hyphens",
  dots: "Dots",
  slashes: "Slashes",
  underscores: "Underscores",
  other: "Other…",
};
type LeaveOut = keyof typeof LEAVE_OUT;

const onlyFor = (...values: Keep[]) => ({
  showWhen: { setting: "keep", values },
});
const more = { group: "More options", isHalf: true } as const;

const settings = z.object({
  /** So that later steps can follow a new name. */
  id: z.string().optional(),
  name: z
    .string("Give this value a name")
    .trim()
    .min(1, "Give this value a name")
    .regex(/^[^<>\r\n]*$/, "A name cannot have < or >")
    .meta(
      shown({
        title: "Name",
        field: {
          kind: "text",
          placeholder: "e.g. Vehicle number",
          isPlain: true,
        },
      }),
    ),
  /** Missing if nothing was typed. It may well be empty once a field is filled in. */
  text: z
    .string("Add text or choose a field")
    .optional()
    .meta(
      shown({
        title: "Text",
        field: {
          kind: "long-text",
          isShort: true,
          placeholder: "Type text or insert a field",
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
          isHalf: true,
          summary: { text: "{}" },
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
          isHalf: true,
          summary: { text: "only {}" },
        },
      }),
    ),
  dateFormat: z
    .enum(Object.keys(DATE_FORMATS) as DateFormat[], "Choose a format")
    .default("d/m/yyyy")
    .meta(
      shown({
        title: "Date format",
        field: {
          kind: "choice",
          names: DATE_FORMATS,
          ...onlyFor("date"),
          isHalf: true,
        },
      }),
    ),
  dateOrder: z
    .enum(["day-first", "month-first"], "Choose what comes first")
    .default("day-first")
    .meta(
      shown({
        title: "Day first or month first?",
        field: {
          kind: "choice",
          names: { "day-first": "Day first", "month-first": "Month first" },
          hints: {
            "day-first": "04/07 is 4 July.",
            "month-first": "04/07 is 7 April.",
          },
          ...onlyFor("date"),
          isHalf: true,
        },
      }),
    ),
  leaveOut: z
    .array(
      z.enum(Object.keys(LEAVE_OUT) as LeaveOut[], "Choose what to leave out"),
    )
    .default([])
    .meta(
      shown({
        title: "Leave out",
        field: {
          kind: "choices",
          names: LEAVE_OUT,
          descriptionWhen: [
            {
              setting: "keep",
              values: ["letters-digits", "letters", "digits"],
              description: "Spaces and punctuation are already left out.",
            },
          ],
          ...onlyFor(...CAN_LEAVE_OUT),
          summary: { text: "leave out {}" },
        },
      }),
    ),
  otherCharacters: z
    .string("Enter the characters to leave out")
    .default("")
    .meta(
      shown({
        title: "Other characters",
        field: {
          kind: "text",
          placeholder: "Type the characters to remove",
          showWhen: { setting: "leaveOut", values: ["other"] },
        },
      }),
    ),
  mustBe: z
    .enum(Object.keys(MUST_BE) as MustBe[], "Choose what it must be")
    .default("anything")
    .meta(
      shown({
        title: "Must be",
        field: {
          kind: "choice",
          names: Object.fromEntries(
            Object.entries(MUST_BE).map(([id, { name }]) => [id, name]),
          ),
          isHalf: true,
          summary: { text: "must be {}" },
        },
      }),
    ),
  ifUnfit: z
    .enum(["keep", "empty", "stop"], "Choose what happens")
    .default("keep")
    .meta(
      shown({
        title: "If it does not fit",
        field: {
          kind: "choice",
          names: {
            keep: "Keep it as written",
            empty: "Leave it empty",
            stop: "Stop the run",
          },
          unusedWhen: [
            { setting: "keep", values: ALWAYS_FITS },
            { setting: "mustBe", values: ["anything"] },
          ],
          isHalf: true,
          summary: { text: "else {}", isAlwaysSaid: true },
        },
      }),
    ),
  find: z
    .string("Write the text to find")
    .default("")
    .meta(
      shown({
        title: "Find",
        field: {
          kind: "text",
          placeholder: "Find text",
          ...more,
          summary: { text: "replace “{}”" },
        },
      }),
    ),
  replaceWith: z
    .string("Write the new text")
    .default("")
    .meta(
      shown({
        title: "Replace with",
        field: { kind: "text", placeholder: "Leave blank to remove", ...more },
      }),
    ),
  most: z.coerce
    .number("Use a whole number for Shorten")
    .int("Use a whole number for Shorten")
    .min(1, "Shorten to at least 1 character")
    .optional()
    .meta(
      shown({
        title: "Shorten",
        field: {
          kind: "number",
          placeholder: "Number of characters",
          ...more,
          summary: { text: "at most {} characters" },
        },
      }),
    ),
  ifEmpty: z
    .string("Write a text")
    .default("")
    .meta(
      shown({
        title: "Text if the result is empty",
        field: { kind: "text", placeholder: "e.g. Customer", ...more },
      }),
    ),
});
type Value = z.infer<typeof settings>;

const value = settings
  .refine(({ text }) => text !== undefined, {
    path: ["text"],
    error: "Add text or choose a field",
    // Beside a missing name, both are said at once.
    when: () => true,
  })
  .refine(({ find, replaceWith }) => find !== "" || replaceWith === "", {
    path: ["find"],
    error: "Write the text to find",
  })
  .refine(
    ({ leaveOut, otherCharacters }) =>
      !leaveOut.includes("other") || otherCharacters !== "",
    { path: ["otherCharacters"], error: "Enter the characters to leave out" },
  );

const plain = (name: string) => name.trim().toLowerCase();

const input = z
  .object({
    values: z
      .array(value, "Add at least one value")
      .min(1, "Add at least one value")
      .meta(
        shown({
          title: "Values",
          field: {
            kind: "list",
            itemName: "value",
            idSetting: "id",
            empty: {
              icon: "case-sensitive",
              text: "Add a value to clean up text from an earlier step.",
            },
            pages: {
              setting: "keep",
              icons: {
                everything: "case-sensitive",
                "letters-digits": "case-sensitive",
                letters: "case-sensitive",
                digits: "hash",
                number: "hash",
                mobile: "phone",
                email: "mail",
                link: "link",
                date: "calendar-days",
              },
            },
            tryIt: { title: "Try it", exampleFrom: "text" },
          },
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
        message: "Another value has this name. Choose a different one",
      });
    }
  })
  .describe(
    "Clean up values for the next steps. Extra spaces are always removed.",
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
  tryIt: {
    values({ item, example, timeZone }) {
      // The name says nothing about the result, and may not be there yet.
      const { success, data } = settings
        .omit({ name: true })
        .safeParse({ ...item, text: example });
      if (!success) return null;
      const result = cleaned(data, {
        most: limits.charactersPerFormattedText,
        timeZone,
      });
      if ("problem" in result) {
        return {
          text: "Run stopped",
          note: "The example does not fit. This run would stop.",
        };
      }
      const { text, isUnfit } = result;
      if (!isUnfit) return { text };
      return {
        text,
        note:
          data.ifUnfit === "keep"
            ? "Does not fit. The original text is kept."
            : "Does not fit. The result is empty.",
      };
    },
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
  value: Omit<Value, "id" | "name">,
  { most, timeZone }: { most: number; timeZone: string },
): { text: string; isUnfit?: true } | { problem: string } {
  const { text: written = "" } = value;
  const orIfEmpty = (text: string) => ({
    text: text.trim() ? text : value.ifEmpty || text,
  });
  // Such as a question that was left blank. There is nothing that could fit.
  if (written.trim() === "") return orIfEmpty("");

  const doesNotFit = (what: string) =>
    ({
      keep: { text: written, isUnfit: true as const },
      empty: { ...orIfEmpty(""), isUnfit: true as const },
      stop: {
        problem: `“${written.trim().slice(0, 100)}” is not ${what}`,
      },
    })[value.ifUnfit];

  const found = kept({ ...value, text: written }, timeZone);
  if (found === null) return doesNotFit(WHAT[value.keep] ?? "as expected");
  const changed = inLetters(found, value.letters);
  // Leaving out the dash of “S - P” leaves two spaces.
  const rest = withoutExtraSpaces(
    CAN_LEAVE_OUT.includes(value.keep)
      ? withoutCharacters(changed, {
          noSpaces: value.leaveOut.includes("spaces"),
          noHyphens: value.leaveOut.includes("hyphens"),
          noDots: value.leaveOut.includes("dots"),
          noSlashes: value.leaveOut.includes("slashes"),
          noUnderscores: value.leaveOut.includes("underscores"),
          noCharacters: value.leaveOut.includes("other")
            ? value.otherCharacters
            : "",
        })
      : changed,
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
